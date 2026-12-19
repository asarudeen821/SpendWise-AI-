import crypto from 'crypto';
import { generateSecret, generateSync } from 'otplib';
import type { Response } from 'supertest';
import { hashPassword, newRefreshToken, signAccessToken } from '../lib/auth';
import { sealSecret } from '../lib/crypto';
import { withTenant } from '../lib/tenant';
import { disconnectDb, Membership, Merchant, PendingSignup, Session, User, Vendor } from '../models';
import type { Role } from '../models/Membership';
import { deleteMerchantsCascade } from '../services/settings.service';

const rand = () => crypto.randomBytes(4).toString('hex');
export const PASSWORD = 'Test@1234';
let hashPromise: Promise<string> | undefined;

export async function createCompany(label: string, paused = false) {
  return Merchant.create({ name: `Test ${label}`, slug: `t-${label}-${rand()}`, paused });
}

// Every test user gets a live session so its access token passes the auth middleware.
const tokens = new Map<string, string>();

const totpSecrets = new Map<string, string>();

/** A valid TOTP code for a user made with `totp: true`; offsetSeconds shifts the clock (30 = next step). */
export function totpCode(user: User, offsetSeconds = 0): string {
  return generateSync({
    secret: totpSecrets.get(user.id)!,
    strategy: 'totp',
    epoch: Math.floor(Date.now() / 1000) + offsetSeconds,
  });
}

export async function createUser(
  opts: {
    platform?: boolean;
    twoFactorOn?: boolean;
    /** Enrols an authenticator secret (stored AES-256-GCM sealed) and turns 2FA on. */
    totp?: boolean;
    memberships?: { merchantId: string; role: Role }[];
  } = {},
) {
  const secret = opts.totp ? generateSecret() : null;
  const user = await User.create({
    email: `u-${rand()}@test.example`,
    name: 'Test User',
    passwordHash: await (hashPromise ??= hashPassword(PASSWORD)),
    isPlatformAdmin: opts.platform ?? false,
    twoFactorOn: opts.twoFactorOn ?? opts.totp ?? false,
    totpSecret: secret ? sealSecret(secret) : null,
  });
  if (secret) totpSecrets.set(user.id, secret);
  const membershipBase = Date.now();
  for (const [idx, m] of (opts.memberships ?? []).entries()) {
    await Membership.create({ userId: user.id, ...m, createdAt: new Date(membershipBase + idx * 10) });
  }
  const session = await Session.create({ userId: user.id, refreshTokenHash: newRefreshToken().hash });
  tokens.set(user.id, signAccessToken(user.id, session.id));
  return user;
}

/** Authorization header for a user made by createUser(). */
export const bearer = (user: User) => `Bearer ${tokens.get(user.id)}`;

/** Extract the raw refresh cookie value from a response ('' if none / cleared). */
export function refreshCookie(res: Response): string {
  const set = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const line = set.find((c) => c.startsWith('sw_refresh='));
  return line ? line.split(';')[0].slice('sw_refresh='.length) : '';
}
export const rawSetCookie = (res: Response) =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('sw_refresh=')) ?? '';

export const createVendor = (merchantId: string, name: string) =>
  withTenant(merchantId, (db) => db.create(Vendor, { name }));

/** Removes test companies and all their tenant documents; users (and their sessions) are removed explicitly. */
export async function cleanup(merchantIds: string[], userIds: string[]) {
  if (merchantIds.length) await deleteMerchantsCascade(merchantIds);
  if (userIds.length) {
    await Session.deleteMany({ userId: { $in: userIds } });
    await Membership.deleteMany({ userId: { $in: userIds } });
    await User.deleteMany({ _id: { $in: userIds } });
  }
}

/** Removes accounts made through sign-up: each user, the companies they belong to, any pending sign-up. */
export async function cleanupAccounts(emails: string[]) {
  const users = await User.find({ email: { $in: emails } }).select('_id');
  const userIds = users.map((u) => u.id);
  const memberships = userIds.length ? await Membership.find({ userId: { $in: userIds } }).select('merchantId') : [];
  const merchantIds = [...new Set(memberships.map((m) => m.merchantId))];
  await cleanup(merchantIds, userIds);
  await PendingSignup.deleteMany({ email: { $in: emails } });
}

export const closeDb = () => disconnectDb();
