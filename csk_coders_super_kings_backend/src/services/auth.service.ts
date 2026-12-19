import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { verifySync } from 'otplib';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  IDLE_LIMIT_MS,
  hashPassword,
  newRefreshToken,
  sha256,
  signAccessToken,
  verifyPassword,
} from '../lib/auth';
import { serializeAvatar } from '../lib/avatar';
import { openSecret } from '../lib/crypto';
import { AppError, unauthorized } from '../lib/errors';
import { BackupCode, LoginChallenge, Membership, Merchant, Session, User } from '../models';
import type { LoginInput, TwoFactorInput } from '../validators/auth';

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MS = 15 * 60 * 1000;
export const CHALLENGE_MS = 5 * 60 * 1000;
export const MAX_CHALLENGE_ATTEMPTS = 5;
export const TRUST_DEVICE_MS = 30 * 24 * 3600 * 1000;

const GENERIC_FAILURE = 'Invalid email or password';
const tooManyTries = () => new AppError(429, 'RATE_LIMITED', 'Too many tries');
const challengeExpired = () => new AppError(410, 'CHALLENGE_EXPIRED', 'expired');

export interface ClientCtx {
  ip: string;
  userAgent: string;
}

let dummyHash: Promise<string> | undefined;

/** Browser and OS names from a User-Agent (null when not recognised). */
export function parseUserAgent(ua: string): { browser: string | null; os: string | null } {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox'
    : /Safari\//.test(ua) ? 'Safari' : null;
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS'
    : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null;
  return { browser, os };
}

export function deviceLabel(ua: string): string {
  const { browser, os } = parseUserAgent(ua);
  return browser && os ? `${browser} on ${os}` : browser ?? os ?? 'Unknown device';
}

export const publicUser = (u: User) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  twoFactorOn: u.twoFactorOn,
  isPlatformAdmin: u.isPlatformAdmin,
  lastMerchantId: u.lastMerchantId,
  avatarUrl: u.avatarUrl,
  avatarColor: u.avatarColor,
  avatar: serializeAvatar(u),
});
export type PublicUser = ReturnType<typeof publicUser>;

/** Only this user's own memberships. */
export async function membershipsOf(userId: string) {
  const rows = await Membership.find({ userId }).sort({ createdAt: 1 });
  if (rows.length === 0) return [];
  const merchants = await Merchant.find({ _id: { $in: rows.map((m) => m.merchantId) } });
  const byId = new Map(merchants.map((m) => [m.id, m]));
  return rows
    .map((m) => {
      const merchant = byId.get(m.merchantId);
      if (!merchant) return null;
      return {
        merchantId: m.merchantId,
        slug: merchant.slug,
        name: merchant.name,
        logoUrl: merchant.logoUrl,
        role: m.role,
        status: merchant.paused ? ('PAUSED' as const) : ('ACTIVE' as const),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

/** Which company a user-level event (sign-in / sign-out) is recorded under in the audit log. */
export async function auditMerchantId(user: User, memberships?: { merchantId: string }[]) {
  if (user.lastMerchantId) return user.lastMerchantId;
  return (memberships ?? (await membershipsOf(user.id)))[0]?.merchantId ?? null;
}

async function startSession(user: User, ctx: ClientCtx, remember: boolean, trusted2faUntil: Date | null) {
  const token = newRefreshToken();
  const session = await Session.create({
    userId: user.id,
    refreshTokenHash: token.hash,
    deviceLabel: deviceLabel(ctx.userAgent),
    ip: ctx.ip.slice(0, 64),
    userAgent: ctx.userAgent.slice(0, 500),
    trusted2faUntil,
    remember,
    lastSeenAt: new Date(),
  });
  return { session, refreshToken: token.raw };
}

const revokeAllSessions = (userId: string) =>
  Session.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } });

/** One atomic pipeline update: the 5th failure and the lock cannot race apart. */
async function recordFailedLogin(userId: string) {
  const lockAt = new Date(Date.now() + LOCK_MS);
  await User.collection.updateOne(
    { _id: userId } as unknown as Record<string, never>,
    [
      {
        $set: {
          failedLogins: { $add: [{ $ifNull: ['$failedLogins', 0] }, 1] },
          lockedUntil: {
            $cond: [
              { $gte: [{ $add: [{ $ifNull: ['$failedLogins', 0] }, 1] }, MAX_FAILED_LOGINS] },
              lockAt,
              '$lockedUntil',
            ],
          },
          updatedAt: new Date(),
        },
      },
    ],
  );
}

/** A device is trusted when its current refresh cookie belongs to this user's live, 2FA-trusted session. */
async function trustedUntilFor(userId: string, presentedRefreshToken?: string): Promise<Date | null> {
  if (!presentedRefreshToken) return null;
  const s = await Session.findOne({
    refreshTokenHash: sha256(presentedRefreshToken),
    userId,
    revokedAt: null,
    trusted2faUntil: { $gt: new Date() },
  });
  return s?.trusted2faUntil ?? null;
}

/** Creates the session + tokens: shared by password login and the 2FA step. */
export async function finishSignIn(user: User, ctx: ClientCtx, remember: boolean, trustedUntil: Date | null) {
  const { session, refreshToken } = await startSession(user, ctx, remember, trustedUntil);
  const memberships = await membershipsOf(user.id);
  return {
    requires2fa: false as const,
    accessToken: signAccessToken(user.id, session.id),
    refreshToken,
    sessionId: session.id,
    remember,
    user: publicUser(user),
    memberships,
    auditMerchantId: await auditMerchantId(user, memberships),
    deviceLabel: session.deviceLabel,
    userRow: user,
  };
}
export type SignedIn = Awaited<ReturnType<typeof finishSignIn>>;
export type LoginResult = { requires2fa: true; challengeId: string } | SignedIn;

export async function login(input: LoginInput, ctx: ClientCtx, presentedRefreshToken?: string): Promise<LoginResult> {
  const user = await User.findOne({ email: input.email.trim().toLowerCase() }).select('+passwordHash +totpSecret');
  if (!user || !user.passwordHash) {
    await verifyPassword(input.password, await (dummyHash ??= hashPassword('not-a-real-password')));
    throw unauthorized(GENERIC_FAILURE);
  }

  if (user.lockedUntil) {
    if (user.lockedUntil.getTime() > Date.now()) throw tooManyTries();
    await User.updateOne({ _id: user.id }, { $set: { failedLogins: 0, lockedUntil: null } });
    user.failedLogins = 0;
    user.lockedUntil = null;
  }

  if (!(await verifyPassword(input.password, user.passwordHash))) {
    await recordFailedLogin(user.id);
    throw unauthorized(GENERIC_FAILURE);
  }
  if (!user.isActive) throw unauthorized(GENERIC_FAILURE);
  if (user.failedLogins > 0) {
    await User.updateOne({ _id: user.id }, { $set: { failedLogins: 0 } });
    user.failedLogins = 0;
  }

  const trustedUntil = await trustedUntilFor(user.id, presentedRefreshToken);
  if (user.twoFactorOn && !trustedUntil) {
    const challenge = await LoginChallenge.create({
      userId: user.id,
      expiresAt: new Date(Date.now() + CHALLENGE_MS),
      remember: input.remember,
    });
    return { requires2fa: true, challengeId: challenge.id };
  }

  return finishSignIn(user, ctx, input.remember, trustedUntil);
}

// ---------------------------------------------------------------- two-step check

const BACKUP_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const normalizeBackupCode = (c: string) => c.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Replaces the user's backup codes with fresh ones. Returns the plaintext once; only hashes are stored. */
export async function regenerateBackupCodes(userId: string, count = 10): Promise<string[]> {
  const codes = Array.from({ length: count }, () => {
    const c = Array.from({ length: 10 }, () => BACKUP_ALPHABET[crypto.randomInt(BACKUP_ALPHABET.length)]).join('');
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  });
  const rows = await Promise.all(codes.map(async (c) => ({ userId, codeHash: await bcrypt.hash(normalizeBackupCode(c), 10) })));
  await BackupCode.deleteMany({ userId });
  await BackupCode.insertMany(rows);
  return codes;
}

/** Single use: the matching code is claimed with a conditional update, so a double submit can't spend it twice. */
export async function consumeBackupCode(userId: string, input: string): Promise<boolean> {
  const wanted = normalizeBackupCode(input);
  const codes = await BackupCode.find({ userId, usedAt: null });
  for (const code of codes) {
    if (await bcrypt.compare(wanted, code.codeHash)) {
      const res = await BackupCode.updateOne({ _id: code.id, usedAt: null }, { $set: { usedAt: new Date() } });
      return res.modifiedCount === 1;
    }
  }
  return false;
}

/** TOTP with a +-1 step window (30 s either side). Each time step is accepted once (replay guard). */
export async function checkTotp(user: User, code: string): Promise<boolean> {
  if (!user.totpSecret) return false;
  const result = verifySync({ secret: openSecret(user.totpSecret), token: code, strategy: 'totp', epochTolerance: 30 });
  if (!result.valid) return false;
  const matchedStep = Math.floor(Date.now() / 1000 / 30) + result.delta;
  const updated = await User.findOneAndUpdate(
    { _id: user.id, $or: [{ totpLastStep: null }, { totpLastStep: { $lt: matchedStep } }] },
    { $set: { totpLastStep: matchedStep } },
  );
  return !!updated;
}

/**
 * Completes a sign-in that needed 2FA. A challenge must exist, be unused and unexpired (else 410).
 * Each attempt is reserved first (atomically), so at most 5 are ever evaluated; a wrong 5th burns it.
 */
export async function verifyTwoFactor(input: TwoFactorInput, ctx: ClientCtx) {
  const reserved = await LoginChallenge.findOneAndUpdate(
    {
      _id: input.challengeId,
      usedAt: null,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: MAX_CHALLENGE_ATTEMPTS },
    },
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  );
  if (!reserved) throw challengeExpired();

  const user = await User.findById(reserved.userId).select('+passwordHash +totpSecret');
  if (!user || !user.isActive) throw challengeExpired();

  const method = input.code !== undefined ? ('totp' as const) : ('backup_code' as const);
  const ok = input.code !== undefined
    ? await checkTotp(user, input.code)
    : await consumeBackupCode(user.id, input.backupCode as string);

  if (!ok) {
    if (reserved.attempts >= MAX_CHALLENGE_ATTEMPTS) {
      await LoginChallenge.updateOne({ _id: input.challengeId, usedAt: null }, { $set: { usedAt: new Date() } });
    }
    throw new AppError(401, 'INVALID_CODE', 'Invalid code');
  }

  const claim = await LoginChallenge.updateOne(
    { _id: input.challengeId, usedAt: null },
    { $set: { usedAt: new Date() } },
  );
  if (claim.modifiedCount !== 1) throw challengeExpired();

  const seenBefore = await Session.countDocuments({ userId: user.id, userAgent: ctx.userAgent.slice(0, 500), city: null });
  const trustedUntil = input.trustDevice ? new Date(Date.now() + TRUST_DEVICE_MS) : null;
  const signedIn = await finishSignIn(user, ctx, reserved.remember, trustedUntil);
  return { ...signedIn, method, newDevice: seenBefore === 0, city: null as string | null };
}

// ---------------------------------------------------------------- refresh / logout / me

export async function refresh(rawToken: string | undefined, ctx: ClientCtx) {
  if (!rawToken) throw unauthorized('No session');
  const old = await Session.findOne({ refreshTokenHash: sha256(rawToken) });
  if (!old) throw unauthorized('Invalid session');

  if (old.revokedAt) {
    await revokeAllSessions(old.userId);
    throw unauthorized('Session ended, please sign in again');
  }
  if (Date.now() - old.lastSeenAt.getTime() > IDLE_LIMIT_MS) {
    await Session.updateOne({ _id: old.id }, { $set: { revokedAt: new Date() } });
    throw unauthorized('Session expired, please sign in again');
  }
  const user = await User.findById(old.userId);
  if (!user || !user.isActive) throw unauthorized('Account disabled');

  // Conditional revoke: if two requests race with the same token, only one wins.
  const rev = await Session.updateOne({ _id: old.id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  if (rev.modifiedCount !== 1) {
    await revokeAllSessions(old.userId);
    throw unauthorized('Session ended, please sign in again');
  }

  const token = newRefreshToken();
  const session = await Session.create({
    userId: user.id,
    refreshTokenHash: token.hash,
    deviceLabel: old.deviceLabel,
    ip: ctx.ip.slice(0, 64),
    userAgent: ctx.userAgent.slice(0, 500),
    city: old.city,
    trusted2faUntil: old.trusted2faUntil,
    remember: old.remember,
    lastSeenAt: new Date(),
  });

  return {
    accessToken: signAccessToken(user.id, session.id),
    refreshToken: token.raw,
    remember: session.remember,
    user: publicUser(user),
    memberships: await membershipsOf(user.id),
  };
}

/** Revokes the session(s) identified by the cookie and/or the access token. Returns who signed out (for audit). */
export async function logout(opts: { refreshToken?: string; sessionId?: string }) {
  const or: Record<string, unknown>[] = [];
  if (opts.refreshToken) or.push({ refreshTokenHash: sha256(opts.refreshToken) });
  if (opts.sessionId) or.push({ _id: opts.sessionId });
  if (or.length === 0) return null;

  const sessions = await Session.find({ $or: or, revokedAt: null });
  if (sessions.length === 0) return null;
  await Session.updateMany({ _id: { $in: sessions.map((s) => s.id) } }, { $set: { revokedAt: new Date() } });

  const first = sessions[0];
  const user = await User.findById(first.userId);
  if (!user) return null;
  return {
    user,
    sessionId: first.id,
    deviceLabel: first.deviceLabel,
    auditMerchantId: await auditMerchantId(user),
  };
}

/** Signs the user out everywhere: every live session ends, so every access token and refresh cookie stops working. */
export async function logoutAll(userId: string) {
  const user = await User.findById(userId);
  const res = await Session.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
  return { user: user as User, ended: res.modifiedCount ?? 0, auditMerchantId: user ? await auditMerchantId(user) : null };
}

export async function me(userId: string) {
  const user = await User.findById(userId);
  if (!user || !user.isActive) throw unauthorized('Account disabled');
  return { user: publicUser(user), memberships: await membershipsOf(user.id) };
}

export { ACCESS_TOKEN_TTL_SECONDS };
