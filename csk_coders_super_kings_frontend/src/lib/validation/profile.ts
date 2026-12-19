import { z } from 'zod';
import { LANGUAGE_CODES, type LanguageCode } from '@/api/profile';
import { usesEmail } from '@/lib/passwordStrength';
import { OTHER_COUNTRY, PHONE_COUNTRIES, phoneProblem } from '@/lib/phone';
import { MIN_PASSWORD_LENGTH } from '@/lib/validation/resetPassword';

// Same rules as the server (validators/profile.ts), so a form that passes here is accepted there.

export const LANGUAGE_LABEL: Record<LanguageCode, string> = {
  en: 'English',
  hi: 'हिन्दी (Hindi)',
  ta: 'தமிழ் (Tamil)',
  te: 'తెలుగు (Telugu)',
  kn: 'ಕನ್ನಡ (Kannada)',
  mr: 'मराठी (Marathi)',
  bn: 'বাংলা (Bengali)',
};

const PHONE_COUNTRY_CODES = [...PHONE_COUNTRIES.map((c) => c.iso), OTHER_COUNTRY.iso];

/** The phone is a country plus a digits-only number (lib/phone.ts); it is saved as E.164. */
export const detailsSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Enter your name')
      .max(100, 'Keep your name under 100 characters'),
    jobTitle: z.string().trim().max(100, 'Keep the job title under 100 characters'),
    phoneCountry: z
      .string()
      .refine((v) => PHONE_COUNTRY_CODES.includes(v), { message: 'Pick a country' }),
    phone: z.string(),
    language: z.enum(LANGUAGE_CODES, { error: 'Pick a language' }),
  })
  .superRefine((v, ctx) => {
    const problem = phoneProblem(v.phone, v.phoneCountry);
    if (problem) ctx.addIssue({ code: 'custom', path: ['phone'], message: problem });
  });
export type DetailsValues = z.infer<typeof detailsSchema>;

/**
 * Change password. Accounts that only sign in with Google or Microsoft have no current password,
 * so `current` is only checked when they have one.
 */
export const passwordSchema = (email: string, hasPassword: boolean) =>
  z
    .object({
      current: hasPassword ? z.string().min(1, 'Enter your current password') : z.string(),
      next: z
        .string()
        .min(1, 'Enter a new password')
        .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`)
        .max(200, 'Keep the password under 200 characters')
        .regex(/\d/, 'Include at least one number')
        .refine((v) => !usesEmail(v, email), { message: "Don't use your email as your password" }),
      confirm: z.string().min(1, 'Type your new password again'),
    })
    .refine((v) => v.next === v.confirm, {
      path: ['confirm'],
      message: "The passwords don't match",
    })
    .refine((v) => !hasPassword || v.current === '' || v.next !== v.current, {
      path: ['next'],
      message: 'Choose a password different from your current one',
    });
export type PasswordValues = z.infer<ReturnType<typeof passwordSchema>>;

export const SIX_DIGITS = /^\d{6}$/;
