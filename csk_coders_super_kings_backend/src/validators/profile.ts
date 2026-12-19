import { z } from 'zod';
import { PALETTE } from '../lib/avatar';
import { paginationQuery } from '../lib/pagination';
import { IDENTITY_PROVIDERS } from '../models/UserIdentity';
import { passwordRule } from './auth';

/** Languages the web app is translated into. */
export const LANGUAGES = ['en', 'hi', 'ta', 'te', 'kn', 'mr', 'bn'] as const;

const nullableText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `Keep the ${label} under ${max} characters`)
    .transform((s) => (s === '' ? null : s))
    .nullable();

export const updateProfileBody = z
  .strictObject({
    name: z.string().trim().min(1, 'Name is required').max(100, 'Keep the name under 100 characters'),
    jobTitle: nullableText(100, 'job title'),
    // E.164: +, country code, number. Spaces, dashes and brackets are dropped first.
    phone: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z
        .string()
        .transform((s) => s.replace(/[\s\-().]/g, ''))
        .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/, 'Use the international format, e.g. +91 98765 43210'))
        .nullable(),
    ),
    language: z.enum(LANGUAGES, `Language must be one of: ${LANGUAGES.join(', ')}`),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Send at least one field to change', path: ['body'] });

/** The JSON form of POST /api/profile/avatar (the multipart form sends a photo instead). */
export const initialsAvatarBody = z.strictObject({
  initials: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .pipe(z.string().regex(/^\p{Lu}{1,3}$/u, 'Use 1 to 3 letters')),
  colour: z
    .string()
    .transform((s) => s.toUpperCase())
    .pipe(z.enum(PALETTE, `Pick one of the palette colours: ${PALETTE.join(', ')}`)),
});

export const changePasswordBody = z.strictObject({
  current: z.string().min(1, 'Enter your current password').max(200).optional(),
  new: passwordRule,
});

export const providerParams = z.object({
  provider: z.enum(IDENTITY_PROVIDERS, 'Provider must be google or microsoft'),
});

export const sessionIdParams = z.object({ id: z.uuid('Invalid session id') });
/** ?limit (1-100, default 25) & cursor; strict, so a typo like ?limt= is a 400, not ignored. */
export const listSessionsQuery = paginationQuery.strict();
export const merchantIdParams = z.object({ merchantId: z.uuid('Invalid company id') });

export type UpdateProfileInput = z.infer<typeof updateProfileBody>;
export type InitialsAvatarInput = z.infer<typeof initialsAvatarBody>;
export type ChangePasswordInput = z.infer<typeof changePasswordBody>;
