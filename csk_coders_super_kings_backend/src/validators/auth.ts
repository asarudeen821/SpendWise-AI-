import { z } from 'zod';
import { COMPANY_SIZES } from '../lib/company';

export const loginBody = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email')),
  password: z.string().min(1, 'Password is required').max(200),
  remember: z.boolean().default(false),
});

export const twoFactorBody = z
  .strictObject({
    challengeId: z.uuid('Invalid challenge id'),
    code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code').optional(),
    backupCode: z.string().trim().min(8, 'Enter a valid backup code').max(32).optional(),
    trustDevice: z.boolean().default(false),
  })
  .refine((v) => (v.code === undefined) !== (v.backupCode === undefined), {
    message: 'Provide either code or backupCode',
    path: ['code'],
  });

const sixDigits = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code');

const country = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .pipe(z.string().regex(/^[A-Z]{2}$/, 'Use a 2-letter country code, e.g. IN'));

/** Every new password: 8+ characters with a number (callers also refuse the e-mail address). */
export const passwordRule = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(200)
  .regex(/\d/, 'Include at least one number');

const personName = z.string().trim().min(1, 'Name is required').max(100);

/**
 * The web form sends { fullName, email, companyName, companySize, country, currency, acceptTerms }:
 * `fullName` is the same as `name`, the password is optional, and the currency is ignored (it comes
 * from the country). The older { name, password, ... } body still works.
 */
export const signupBody = z
  .strictObject({
    name: personName.optional(),
    fullName: personName.optional(),
    email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email')),
    password: passwordRule.optional(),
    companyName: z.string().trim().min(2, 'Company name is required').max(100),
    // Optional: the current form doesn't ask for it (set later in the setup wizard)
    companySize: z.enum(COMPANY_SIZES, { error: 'Pick a company size' }).optional(),
    country: country.optional(),
    currency: z.string().trim().length(3).optional(),
    acceptTerms: z.literal(true, { error: 'Please agree to the terms to continue' }).optional(),
  })
  .refine((v) => v.name !== undefined || v.fullName !== undefined, { message: 'Name is required', path: ['fullName'] })
  .refine((v) => v.password === undefined || v.password.toLowerCase() !== v.email, {
    message: 'Password must not be your email',
    path: ['password'],
  })
  .transform(({ fullName, name, currency: _currency, acceptTerms: _terms, country: c, ...rest }) => ({
    ...rest,
    country: c ?? 'IN',
    name: (name ?? fullName) as string,
  }));

export const verifyEmailBody = z.strictObject({ signupId: z.uuid('Invalid signup id'), code: sixDigits });
export const resendCodeBody = z.strictObject({ signupId: z.uuid('Invalid signup id') });

/** Company details carried through the OAuth round trip (query string of /oauth/:provider/start). */
export const oauthStartQuery = z.strictObject({
  companyName: z.string().trim().min(2, 'Company name is required').max(100),
  companySize: z.enum(COMPANY_SIZES),
  country,
});


export type SignupInput = z.infer<typeof signupBody>;
export type VerifyEmailInput = z.infer<typeof verifyEmailBody>;
export type OAuthStartInput = z.infer<typeof oauthStartQuery>;

export const enableTwoFactorBody = z.strictObject({ code: sixDigits });

/** Sensitive 2FA changes need the password plus a current authenticator or backup code. */
export const reauthBody = z
  .strictObject({
    password: z.string().min(1, 'Password is required').max(200),
    code: sixDigits.optional(),
    backupCode: z.string().trim().min(8, 'Enter a valid backup code').max(32).optional(),
  })
  .refine((v) => (v.code === undefined) !== (v.backupCode === undefined), {
    message: 'Provide either code or backupCode',
    path: ['code'],
  });

/** Profile screen: turning 2FA off / new backup codes with the password alone (a code is optional). */
export const passwordOnlyBody = z.strictObject({
  password: z.string().min(1, 'Password is required').max(200),
});

export type ReauthInput = z.infer<typeof reauthBody> | z.infer<typeof passwordOnlyBody>;
export type LoginInput = z.infer<typeof loginBody>;
export type TwoFactorInput = z.infer<typeof twoFactorBody>;

export const forgotBody = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email')),
});

export const resetBody = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/, 'Invalid reset link'),
  password: z.string().min(8, 'Use at least 8 characters').max(200).regex(/\d/, 'Include at least one number'),
});

/** Why a sign-out happened: the person chose it, or the idle timer ran out. Unknown keys are ignored so logout never fails. */
export const logoutBody = z.object({ reason: z.enum(['manual', 'idle']).optional() });
export type LogoutInput = z.infer<typeof logoutBody>;
