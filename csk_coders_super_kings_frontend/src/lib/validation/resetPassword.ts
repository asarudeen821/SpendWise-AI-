import { z } from 'zod';

export const forgotSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Enter your work email')
    .pipe(z.email('Enter a valid work email')),
});
export type ForgotValues = z.infer<typeof forgotSchema>;

export const MIN_PASSWORD_LENGTH = 10;

export type StrengthLevel = 0 | 1 | 2 | 3 | 4;

const LABELS = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'] as const;

export interface PasswordStrength {
  level: StrengthLevel;
  label: (typeof LABELS)[StrengthLevel];
}

/** Explainable score: length plus a mix of cases, digits and symbols. */
export function passwordStrength(password: string): PasswordStrength {
  if (password.length < MIN_PASSWORD_LENGTH) return { level: 0, label: LABELS[0] };

  let points = 0;
  if (password.length >= 14) points += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) points += 1;
  if (/\d/.test(password)) points += 1;
  if (/[^A-Za-z0-9]/.test(password)) points += 1;

  const level = Math.max(1, points) as StrengthLevel;
  return { level, label: LABELS[level] };
}

export const resetSchema = z
  .object({
    password: z
      .string()
      .min(1, 'Enter a new password')
      .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`)
      // The server also requires a number
      .regex(/\d/, 'Include at least one number'),
    confirm: z.string().min(1, 'Type your new password again'),
  })
  .refine((v) => v.password === v.confirm, {
    path: ['confirm'],
    message: "The passwords don't match",
  });
export type ResetValues = z.infer<typeof resetSchema>;
