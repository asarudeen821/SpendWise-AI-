import type { UseFormReturn } from 'react-hook-form';
import { z } from 'zod';
import type { SignUpRequest } from '@/api/auth';
import { DEFAULT_COMPANY_LOCALE } from '@/lib/companyOptions';
import {
  PASSWORD_MESSAGES,
  PASSWORD_MIN_LENGTH,
  hasNumber,
  usesEmail,
} from '@/lib/passwordStrength';

/** Free email providers. Allowed, but we nudge people to use their work email. */
const PERSONAL_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'icloud.com',
  'me.com',
  'proton.me',
  'protonmail.com',
  'rediffmail.com',
  'aol.com',
  'zoho.com',
]);

export function isPersonalEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split('@')[1];
  if (!domain) return false;
  return PERSONAL_EMAIL_DOMAINS.has(domain) || /^yahoo\.[a-z.]+$/.test(domain);
}

/** One form for both steps, so Back keeps everything. Step 1 checks only its own fields. */
const fieldsSchema = z.object({
  // Step 1
  fullName: z.string().trim().min(2, 'Enter your full name').max(80, 'Use 80 characters or fewer'),
  email: z
    .string()
    .trim()
    .min(1, 'Enter your email address')
    .pipe(z.email('Enter a valid email address')),
  // Step 2
  companyName: z
    .string()
    .trim()
    .min(2, 'Enter your company name')
    .max(80, 'Use 80 characters or fewer'),
  password: z
    .string()
    .min(1, { message: PASSWORD_MESSAGES.required, abort: true })
    .min(PASSWORD_MIN_LENGTH, PASSWORD_MESSAGES.length)
    .refine(hasNumber, PASSWORD_MESSAGES.number),
  acceptTerms: z.boolean().refine((agreed) => agreed, 'Please agree to the terms to continue'),
});

/** "Not your email" needs both fields, so it is checked on the whole form. */
export const signUpSchema = fieldsSchema.superRefine((values, ctx) => {
  if (usesEmail(values.password, values.email)) {
    ctx.addIssue({ code: 'custom', path: ['password'], message: PASSWORD_MESSAGES.email });
  }
});

/** What the fields hold while typing. */
export type SignUpFormValues = z.input<typeof signUpSchema>;
/** What a valid form produces. */
export type SignUpValues = z.output<typeof signUpSchema>;

/** The form object shared by both steps. */
export type SignUpForm = UseFormReturn<SignUpFormValues, unknown, SignUpValues>;

export const ACCOUNT_FIELDS = ['fullName', 'email'] as const;

export const signUpDefaults: SignUpFormValues = {
  fullName: '',
  email: '',
  companyName: '',
  password: '',
  acceptTerms: false,
};

/** Only call with values that passed the schema. */
export function toSignUpRequest(values: SignUpValues): SignUpRequest {
  return {
    fullName: values.fullName.trim(),
    email: values.email.trim().toLowerCase(),
    companyName: values.companyName.trim(),
    password: values.password,
    ...DEFAULT_COMPANY_LOCALE,
    acceptTerms: true,
  };
}

/** The emailed code: same rule as the 2-step check. */
export const emailCodeSchema = z.string().regex(/^\d{6}$/, 'Enter all 6 digits');
