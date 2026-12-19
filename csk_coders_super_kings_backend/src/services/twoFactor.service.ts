import { generateSecret, generateURI } from 'otplib';
import QRCode from 'qrcode';
import { sealSecret } from '../lib/crypto';
import { verifyPassword } from '../lib/auth';
import { conflict, unauthorized, unprocessable } from '../lib/errors';
import { BackupCode, Session, User } from '../models';
import type { ReauthInput } from '../validators/auth';
import { auditMerchantId, checkTotp, consumeBackupCode, regenerateBackupCodes } from './auth.service';

async function load(userId: string) {
  const user = await User.findById(userId).select('+passwordHash +totpSecret');
  if (!user || !user.isActive) throw unauthorized('Account disabled');
  return user;
}

async function reauthenticate(user: User, input: ReauthInput) {
  if (!user.twoFactorOn) throw unprocessable('Two-step verification is not on', 'TWO_FACTOR_OFF');
  if (!user.passwordHash) throw unprocessable('Set a password first', 'PASSWORD_NOT_SET');
  if (!(await verifyPassword(input.password, user.passwordHash))) {
    throw unprocessable('Wrong password', 'WRONG_PASSWORD');
  }
  const code = 'code' in input ? input.code : undefined;
  const backupCode = 'backupCode' in input ? input.backupCode : undefined;
  if (code === undefined && backupCode === undefined) return;
  const ok = code !== undefined ? await checkTotp(user, code) : await consumeBackupCode(user.id, backupCode as string);
  if (!ok) throw unprocessable('Invalid code', 'INVALID_CODE');
}

export async function startSetup(userId: string) {
  const user = await load(userId);
  if (user.twoFactorOn) throw conflict('Two-step verification is already on');
  const secret = generateSecret();
  await User.updateOne({ _id: user.id }, { $set: { totpSecret: sealSecret(secret), totpLastStep: null } });
  const otpauthUrl = generateURI({ strategy: 'totp', issuer: 'SpendWise', label: user.email, secret });
  return {
    secret,
    otpauthUrl,
    qrSvg: await QRCode.toString(otpauthUrl, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }),
  };
}

export async function enable(userId: string, code: string) {
  const user = await load(userId);
  if (user.twoFactorOn) throw conflict('Two-step verification is already on');
  if (!user.totpSecret) throw unprocessable('Start the setup first', 'SETUP_NOT_STARTED');
  if (!(await checkTotp(user, code))) throw unprocessable('Invalid code', 'INVALID_CODE');

  await User.updateOne({ _id: user.id }, { $set: { twoFactorOn: true } });
  user.twoFactorOn = true;
  const backupCodes = await regenerateBackupCodes(user.id);
  return { backupCodes, user, auditMerchantId: await auditMerchantId(user) };
}

export async function disable(userId: string, input: ReauthInput) {
  const user = await load(userId);
  await reauthenticate(user, input);
  await Promise.all([
    User.updateOne({ _id: user.id }, { $set: { twoFactorOn: false, totpSecret: null, totpLastStep: null } }),
    BackupCode.deleteMany({ userId }),
    Session.updateMany({ userId }, { $set: { trusted2faUntil: null } }),
  ]);
  user.twoFactorOn = false;
  user.totpSecret = null;
  user.totpLastStep = null;
  return { user, auditMerchantId: await auditMerchantId(user) };
}

export async function newBackupCodes(userId: string, input: ReauthInput) {
  const user = await load(userId);
  await reauthenticate(user, input);
  const backupCodes = await regenerateBackupCodes(user.id);
  return { backupCodes, user, auditMerchantId: await auditMerchantId(user) };
}
