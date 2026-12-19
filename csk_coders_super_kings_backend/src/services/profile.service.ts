import { cropAvatar, serializeAvatar } from '../lib/avatar';
import { IDLE_LIMIT_MS, hashPassword, verifyPassword } from '../lib/auth';
import { AppError, notFound, unauthorized, unprocessable, validation } from '../lib/errors';
import { logger } from '../lib/logger';
import { paginate } from '../lib/pagination';
import { sendMail } from '../lib/mailer';
import { Membership, Merchant, Session, User, UserAvatar, UserIdentity } from '../models';
import type { IdentityProvider } from '../models/UserIdentity';
import type { ChangePasswordInput, InitialsAvatarInput, UpdateProfileInput } from '../validators/profile';
import { membershipsOf, parseUserAgent } from './auth.service';
import * as oauth from './oauth.service';

async function loadUser(userId: string, opts: { secrets?: boolean } = {}) {
  const q = User.findById(userId);
  const user = await (opts.secrets ? q.select('+passwordHash +totpSecret') : q);
  if (!user || !user.isActive) throw unauthorized('Account disabled');
  return user;
}

const serializeIdentity = (i: UserIdentity) => ({
  provider: i.provider,
  email: i.email,
  linkedAt: i.createdAt.toISOString(),
});

// ---------------------------------------------------------------- profile

export async function getProfile(userId: string) {
  const user = await loadUser(userId, { secrets: true });
  const [identities, memberships] = await Promise.all([
    UserIdentity.find({ userId }).sort({ createdAt: 1 }),
    membershipsOf(userId),
  ]);

  const ownedIds = memberships.filter((m) => m.role === 'OWNER').map((m) => m.merchantId);
  const ownerRows = ownedIds.length
    ? await Membership.find({ merchantId: { $in: ownedIds }, role: 'OWNER' }).select('merchantId').lean()
    : [];
  const ownerCount = new Map<string, number>();
  for (const row of ownerRows) ownerCount.set(row.merchantId, (ownerCount.get(row.merchantId) ?? 0) + 1);
  const companies = memberships.map((m) => ({
    ...m,
    isLastOwner: m.role === 'OWNER' && (ownerCount.get(m.merchantId) ?? 0) <= 1,
  }));

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    jobTitle: user.jobTitle,
    phone: user.phone,
    language: user.language,
    avatar: serializeAvatar(user),
    twoFactorOn: user.twoFactorOn,
    hasPassword: !!user.passwordHash,
    providers: identities.map(serializeIdentity),
    companies,
  };
}

export async function updateProfile(userId: string, input: UpdateProfileInput) {
  const user = await loadUser(userId);
  const changed = (Object.keys(input) as (keyof UpdateProfileInput)[]).filter((k) => input[k] !== user[k]);
  if (changed.length) {
    const patch = Object.fromEntries(changed.map((k) => [k, input[k]]));
    await User.updateOne({ _id: userId }, { $set: patch });
  }
  return { changed, profile: await getProfile(userId) };
}

// ---------------------------------------------------------------- avatar

export const avatarUrl = (id: string) => `${oauth.apiBaseUrl()}/api/avatars/${id}.webp`;

export async function setPhotoAvatar(userId: string, upload: Buffer) {
  const user = await loadUser(userId);
  let cropped: Awaited<ReturnType<typeof cropAvatar>>;
  try {
    cropped = await cropAvatar(upload);
  } catch {
    throw validation({ photo: 'This image could not be read. Try a different PNG, JPG or WebP.' });
  }
  await UserAvatar.deleteMany({ userId });
  const row = await UserAvatar.create({ userId, image: cropped.image, mime: cropped.mime });
  const url = avatarUrl(row.id);
  await User.updateOne({ _id: userId }, { $set: { avatarKind: 'PHOTO', avatarUrl: url } });
  user.avatarKind = 'PHOTO';
  user.avatarUrl = url;
  return serializeAvatar(user);
}

export async function setInitialsAvatar(userId: string, input: InitialsAvatarInput) {
  const user = await loadUser(userId);
  await UserAvatar.deleteMany({ userId });
  await User.updateOne(
    { _id: userId },
    { $set: { avatarKind: 'INITIALS', avatarInitials: input.initials, avatarColor: input.colour, avatarUrl: null } },
  );
  user.avatarKind = 'INITIALS';
  user.avatarInitials = input.initials;
  user.avatarColor = input.colour;
  user.avatarUrl = null;
  return serializeAvatar(user);
}

export async function getAvatarImage(id: string) {
  const row = await UserAvatar.findById(id);
  if (!row) throw notFound('Avatar not found');
  return row;
}

// ---------------------------------------------------------------- password

export async function changePassword(userId: string, currentSessionId: string, input: ChangePasswordInput) {
  const user = await loadUser(userId, { secrets: true });

  const hadPassword = !!user.passwordHash;
  if (user.passwordHash) {
    if (input.current === undefined) throw validation({ current: 'Enter your current password' });
    if (!(await verifyPassword(input.current, user.passwordHash))) throw unprocessable('Wrong password', 'WRONG_PASSWORD');
    if (await verifyPassword(input.new, user.passwordHash)) {
      throw validation({ new: 'Choose a password different from your current one' });
    }
  } else if (input.current !== undefined) {
    throw validation({ current: "You don't have a password yet; leave this out to set one" });
  }
  if (input.new.toLowerCase() === user.email) throw validation({ new: 'Password must not be your email' });

  await User.updateOne(
    { _id: userId },
    { $set: { passwordHash: await hashPassword(input.new), failedLogins: 0, lockedUntil: null } },
  );
  const res = await Session.updateMany(
    { userId, revokedAt: null, _id: { $ne: currentSessionId } },
    { $set: { revokedAt: new Date() } },
  );
  return { user, hadPassword, revoked: res.modifiedCount ?? 0 };
}

export async function sendPasswordChangedMail(user: User, deviceLabel: string, hadPassword: boolean, revoked: number) {
  const when = new Date().toUTCString();
  await sendMail({
    to: user.email,
    subject: hadPassword ? 'Your SpendWise password was changed' : 'A password was set on your SpendWise account',
    text: [
      `Hi ${user.name},`,
      '',
      `${hadPassword ? 'Your password was changed' : 'A password was set on your account'} on ${when} from ${deviceLabel}.`,
      ...(revoked > 0 ? [`We signed you out on ${revoked} other ${revoked === 1 ? 'device' : 'devices'}.`] : []),
      '',
      "If this wasn't you, reset your password straight away and contact support.",
      '— SpendWise',
    ].join('\n'),
  }).catch((err: Error) => logger.error({ err: err.message, userId: user.id }, 'password-changed mail failed'));
}

// ---------------------------------------------------------------- linked accounts

export async function connectProvider(userId: string, sessionId: string, provider: IdentityProvider) {
  if (!oauth.isConfigured(provider)) throw new AppError(404, 'PROVIDER_NOT_CONFIGURED', 'This sign-in method is not available');
  if (await UserIdentity.findOne({ userId, provider }).lean()) {
    throw new AppError(409, 'ALREADY_LINKED', 'That account type is already linked. Disconnect it first.');
  }
  const ticket = oauth.createLinkTicket(provider, userId, sessionId);
  return { url: `${oauth.apiBaseUrl()}/api/auth/oauth/${provider}/link?ticket=${encodeURIComponent(ticket)}` };
}

export async function disconnectProvider(userId: string, provider: IdentityProvider) {
  const user = await loadUser(userId, { secrets: true });
  const identities = await UserIdentity.find({ userId });
  const target = identities.find((i) => i.provider === provider);
  if (!target) throw notFound('That account is not linked');
  if (!user.passwordHash && identities.length === 1) {
    throw unprocessable(
      'This is the only way you can sign in. Set a password or link another account first.',
      'LAST_SIGN_IN_METHOD',
    );
  }
  await UserIdentity.deleteOne({ _id: target.id });
  return { user, identity: serializeIdentity(target) };
}

// ---------------------------------------------------------------- sessions

export function maskIp(ip: string | null): string | null {
  if (!ip) return null;
  const v4 = ip.replace(/^::ffff:/, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v4)) return v4.replace(/\.\d+$/, '.x');
  if (ip.includes(':')) return `${ip.split(':').filter(Boolean).slice(0, 3).join(':')}::x`;
  return null;
}

export async function listSessions(
  userId: string,
  currentSessionId: string,
  page: { limit: number; cursor?: string } = { limit: 25 },
) {
  const others = await paginate(Session, {
    where: {
      userId,
      revokedAt: null,
      _id: { $ne: currentSessionId },
      lastSeenAt: { $gt: new Date(Date.now() - IDLE_LIMIT_MS) },
    },
    limit: page.limit,
    cursor: page.cursor,
  });
  const current = page.cursor
    ? null
    : await Session.findOne({ _id: currentSessionId, userId, revokedAt: null });
  const rows = current ? [current, ...others.rows] : others.rows;

  const items = rows.map((s) => {
    const { browser, os } = parseUserAgent(s.userAgent ?? '');
    return {
      id: s.id,
      device: s.deviceLabel,
      browser,
      os,
      city: s.city,
      ip: maskIp(s.ip),
      lastSeen: s.lastSeenAt.toISOString(),
      createdAt: s.createdAt.toISOString(),
      current: s.id === currentSessionId,
    };
  });
  return { items, nextCursor: others.nextCursor };
}

export async function revokeSession(userId: string, currentSessionId: string, id: string) {
  if (id === currentSessionId) throw unprocessable('To end this session, sign out instead', 'USE_SIGN_OUT');
  const session = await Session.findOneAndUpdate(
    { _id: id, userId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    { returnDocument: 'before' },
  );
  if (!session) throw notFound('Session not found');
  return session;
}

export async function revokeOtherSessions(userId: string, currentSessionId: string) {
  const res = await Session.updateMany(
    { userId, revokedAt: null, _id: { $ne: currentSessionId } },
    { $set: { revokedAt: new Date() } },
  );
  return res.modifiedCount ?? 0;
}

// ---------------------------------------------------------------- leave a company

export async function leaveCompany(userId: string, merchantId: string) {
  const rows = await Membership.find({ merchantId });
  const mine = rows.find((m) => m.userId === userId);
  if (!mine) throw notFound('You are not a member of that company');
  if (mine.role === 'OWNER' && rows.filter((m) => m.role === 'OWNER').length === 1) {
    throw unprocessable('You are the only owner. Make someone else an owner before you leave.', 'LAST_OWNER');
  }
  const merchant = await Merchant.findById(merchantId);
  await Membership.deleteOne({ _id: mine.id });
  await User.updateOne({ _id: userId, lastMerchantId: merchantId }, { $set: { lastMerchantId: null } });
  const tellIds = rows.filter((m) => m.userId !== userId && (m.role === 'OWNER' || m.role === 'ADMIN')).map((m) => m.userId);
  return { role: mine.role, merchantName: merchant?.name ?? 'the company', tellIds };
}
