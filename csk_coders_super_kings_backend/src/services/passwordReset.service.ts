import crypto from 'crypto';
import { primaryWebOrigin } from '../config/env';
import { hashPassword, sha256 } from '../lib/auth';
import { writeAudit } from '../lib/audit';
import { AppError, validation } from '../lib/errors';
import { logger } from '../lib/logger';
import { sendMail } from '../lib/mailer';
import { passwordChangedMail, passwordResetMail } from '../lib/mailTemplates';
import { PasswordReset, Session, User } from '../models';
import { auditMerchantId } from './auth.service';

export const RESET_TTL_MINUTES = 30;
const RESEND_COOLDOWN_SECONDS = 60;

const invalidLink = () => new AppError(422, 'RESET_LINK_INVALID', 'That link has expired. Send a new one.');

export async function requestReset(email: string): Promise<void> {
  const user = await User.findOne({ email: email.trim().toLowerCase() });
  if (!user || !user.isActive) return;

  const since = new Date(Date.now() - RESEND_COOLDOWN_SECONDS * 1000);
  const recent = await PasswordReset.countDocuments({ userId: user.id, createdAt: { $gt: since } });
  if (recent > 0) return;

  const token = crypto.randomBytes(32).toString('base64url');
  await PasswordReset.updateMany({ userId: user.id, usedAt: null }, { $set: { usedAt: new Date() } });
  await PasswordReset.create({
    userId: user.id,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + RESET_TTL_MINUTES * 60_000),
  });

  void sendMail(
    passwordResetMail(user.email, user.name, `${primaryWebOrigin()}/forgot-password?token=${token}`, RESET_TTL_MINUTES),
  ).catch((err: Error) => logger.error({ err: err.message }, 'password reset mail failed'));
}

export async function resetPassword(token: string, password: string, requestId: string | null) {
  const hash = sha256(token);
  const row = await PasswordReset.findOne({ tokenHash: hash, usedAt: null, expiresAt: { $gt: new Date() } });
  if (!row) throw invalidLink();

  const user = await User.findById(row.userId);
  if (!user || !user.isActive) throw invalidLink();
  if (password.toLowerCase() === user.email) throw validation({ password: 'Password must not be your email' });

  const claimed = await PasswordReset.updateOne(
    { _id: row.id, usedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } },
  );
  if (claimed.modifiedCount !== 1) throw invalidLink();

  await PasswordReset.updateMany({ userId: user.id, usedAt: null }, { $set: { usedAt: new Date() } });
  await User.updateOne(
    { _id: user.id },
    { $set: { passwordHash: await hashPassword(password), failedLogins: 0, lockedUntil: null } },
  );
  await Session.updateMany({ userId: user.id, revokedAt: null }, { $set: { revokedAt: new Date() } });

  const merchantId = await auditMerchantId(user);
  const who = { merchantId, actorId: user.id, requestId };
  const summary = `${user.email} reset their password`;
  await writeAudit(who, 'auth.password_reset', 'User', user.id, summary, {});

  void sendMail(passwordChangedMail(user.email, user.name)).catch((err: Error) =>
    logger.error({ err: err.message }, 'password changed mail failed'),
  );
}
