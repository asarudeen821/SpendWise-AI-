import crypto from 'crypto';
import { env } from '../config/env';
import { hashPassword } from '../lib/auth';
import { writeAudit } from '../lib/audit';
import { currencyForCountry, isPersonalEmail } from '../lib/company';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';
import { devOutbox, sendMail } from '../lib/mailer';
import { verificationCodeMail } from '../lib/mailTemplates';
import { nextSlug, slugify } from '../lib/slug';
import { Membership, Merchant, PendingSignup, User, UserIdentity } from '../models';
import type { SignupInput, VerifyEmailInput } from '../validators/auth';
import { type ClientCtx, finishSignIn } from './auth.service';

export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_CODE_TRIES = 5;

const accountExists = () => new AppError(409, 'ACCOUNT_EXISTS', 'account_exists');
const signupExpired = () => new AppError(410, 'SIGNUP_EXPIRED', 'expired');

const codeMac = (signupId: string, code: string) =>
  crypto.createHmac('sha256', Buffer.from(env.TOKEN_ENC_KEY, 'hex')).update(`${signupId}:${code}`).digest('hex');

const SKIP_MAIL_IN_DEV = false;

async function deliverCode(mail: Parameters<typeof sendMail>[0], code: string): Promise<void> {
  if (SKIP_MAIL_IN_DEV && env.NODE_ENV === 'development') {
    devOutbox.push(mail);
    if (devOutbox.length > 50) devOutbox.shift();
    logger.warn(`[mail skipped] verification code for ${mail.to}: ${code}`);
    return;
  }
  await sendMail(mail);
}

// ---------------------------------------------------------------- step 1: sign-up

export async function signup(input: SignupInput) {
  if (await User.findOne({ email: input.email.trim().toLowerCase() }).lean()) throw accountExists();

  const id = crypto.randomUUID();
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const passwordHash = input.password ? await hashPassword(input.password) : null;

  await PendingSignup.deleteMany({ email: input.email.trim().toLowerCase() });
  await PendingSignup.create({
    _id: id,
    name: input.name,
    email: input.email.trim().toLowerCase(),
    passwordHash,
    companyName: input.companyName,
    companySize: input.companySize ?? null,
    country: input.country,
    codeHash: codeMac(id, code),
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  });

  try {
    await deliverCode(verificationCodeMail(input.email, input.name, code, CODE_TTL_MS / 60000), code);
  } catch (err) {
    await PendingSignup.deleteOne({ _id: id });
    logger.error({ err: (err as Error).message }, 'verification mail failed');
    throw new AppError(503, 'MAIL_FAILED', 'We could not send the email. Please try again in a moment.');
  }

  return { signupId: id, personalEmail: isPersonalEmail(input.email) };
}

export const RESEND_AFTER_SEC = 30;

/** "Resend code": a fresh code and a fresh 10 minutes and 5 tries for the same pending sign-up. */
export async function resendCode(signupId: string) {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const p = await PendingSignup.findOneAndUpdate(
    { _id: signupId, usedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { codeHash: codeMac(signupId, code), expiresAt: new Date(Date.now() + CODE_TTL_MS), attempts: 0 } },
    { returnDocument: 'after' },
  );
  if (!p) throw signupExpired();
  await deliverCode(verificationCodeMail(p.email, p.name, code, CODE_TTL_MS / 60000, true), code);
  return { resendAfterSec: RESEND_AFTER_SEC };
}

// ---------------------------------------------------------------- shared account creation

export interface NewAccount {
  name: string;
  email: string;
  passwordHash: string | null;
  avatarUrl?: string | null;
  companyName: string;
  companySize: string | null;
  country: string;
  via: 'email' | 'google' | 'microsoft';
  identity?: { provider: 'google' | 'microsoft'; subject: string; email: string | null };
}

async function createMerchantWithUniqueSlug(a: NewAccount) {
  const base = slugify(a.companyName);
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await Merchant.find({ slug: { $regex: `^${escaped}(?:-\\d+)?$` } }).select('slug').lean();
    const slug = nextSlug(base, existing.map((r) => r.slug));
    try {
      return await Merchant.create({
        name: a.companyName,
        slug,
        currency: currencyForCountry(a.country),
        companySize: a.companySize,
        country: a.country,
        onboardingStep: 1,
        paused: false,
      });
    } catch (err: unknown) {
      if ((err as { code?: number })?.code === 11000 && attempt < 4) continue;
      throw err;
    }
  }
  throw new Error('Could not allocate unique company slug');
}

/**
 * Creates the User, the company (unique slug, currency from country, ACTIVE, onboarding step 1)
 * and the OWNER membership, plus the 'company.created' audit row.
 */
export async function createAccount(a: NewAccount, requestId: string | null) {
  const email = a.email.trim().toLowerCase();
  if (await User.findOne({ email }).lean()) throw accountExists();

  let user: User;
  try {
    user = await User.create({
      email,
      name: a.name,
      passwordHash: a.passwordHash,
      avatarUrl: a.avatarUrl ?? null,
      avatarKind: a.avatarUrl ? 'PHOTO' : 'INITIALS',
    });
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000) throw accountExists();
    throw err;
  }

  let merchant: Merchant | null = null;
  try {
    if (a.identity) await UserIdentity.create({ userId: user.id, ...a.identity });
    merchant = await createMerchantWithUniqueSlug(a);
    await Membership.create({ userId: user.id, merchantId: merchant.id, role: 'OWNER' });
    await User.updateOne({ _id: user.id }, { $set: { lastMerchantId: merchant.id } });
    user.lastMerchantId = merchant.id;

    await writeAudit(
      { merchantId: merchant.id, actorId: user.id, requestId },
      'company.created',
      'Merchant',
      merchant.id,
      `${user.email} created company ${merchant.name}`,
      { slug: merchant.slug, country: a.country, companySize: a.companySize, currency: merchant.currency, via: a.via },
    );
    return { user, merchant };
  } catch (err) {
    if (merchant) {
      await Membership.deleteMany({ merchantId: merchant.id }).catch(() => undefined);
      await Merchant.deleteOne({ _id: merchant.id }).catch(() => undefined);
    }
    await UserIdentity.deleteMany({ userId: user.id }).catch(() => undefined);
    await User.deleteOne({ _id: user.id }).catch(() => undefined);
    throw err;
  }
}

// ---------------------------------------------------------------- step 2: verify e-mail

export async function verifyEmail(input: VerifyEmailInput, ctx: ClientCtx, requestId: string | null) {
  const p = await PendingSignup.findOneAndUpdate(
    { _id: input.signupId, usedAt: null, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_CODE_TRIES } },
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  );
  if (!p) throw signupExpired();

  const expected = Buffer.from(p.codeHash, 'hex');
  const given = Buffer.from(codeMac(p.id, input.code), 'hex');
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
    if (p.attempts >= MAX_CODE_TRIES) {
      await PendingSignup.updateOne({ _id: p.id, usedAt: null }, { $set: { usedAt: new Date() } });
    }
    throw new AppError(422, 'INVALID_CODE', 'Invalid code');
  }

  const claimed = await PendingSignup.updateOne({ _id: p.id, usedAt: null }, { $set: { usedAt: new Date() } });
  if (claimed.modifiedCount !== 1) throw signupExpired();

  try {
    const { user, merchant } = await createAccount(
      {
        name: p.name,
        email: p.email,
        passwordHash: p.passwordHash,
        companyName: p.companyName,
        companySize: p.companySize,
        country: p.country,
        via: 'email',
      },
      requestId,
    );

    return { ...(await finishSignIn(user, ctx, false, null)), merchant };
  } catch (err) {
    await PendingSignup.updateOne({ _id: p.id }, { $set: { usedAt: null } }).catch(() => undefined);
    throw err;
  }
}
