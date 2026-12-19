import { z } from 'zod';
import {
  BRAND_COLOUR_VALUES,
  CURRENCY_VALUES,
  DATA_FILE_MAX_BYTES,
  INVITE_ROLE_VALUES,
  LOGO_MAX_BYTES,
  TIME_ZONE_VALUES,
} from '@/lib/onboardingOptions';

// ---- Step 1: Company --------------------------------------------------------

export const companyStepSchema = z.object({
  name: z.string().trim().min(2, 'Enter your company name').max(80, 'Use 80 characters or fewer'),
  brandColour: z.enum(BRAND_COLOUR_VALUES),
  currency: z.enum(CURRENCY_VALUES, 'Choose a currency'),
  timeZone: z.enum(TIME_ZONE_VALUES, 'Choose a time zone'),
  fyStartMonth: z.number('Choose a month').int().min(1, 'Choose a month').max(12),
});
export type CompanyStepInput = z.input<typeof companyStepSchema>;
export type CompanyStepValues = z.output<typeof companyStepSchema>;

/** Logo types the API accepts (it checks the file's bytes too); the file picker offers these. */
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const LOGO_PROBLEM = 'Use a PNG, JPG or WebP file up to 1 MB';

/** A reason the logo can't be used, or null when it's fine. Checked before uploading. */
export function validateLogo(file: File): string | null {
  const okType = (LOGO_TYPES as readonly string[]).includes(file.type);
  return okType && file.size <= LOGO_MAX_BYTES ? null : LOGO_PROBLEM;
}

// ---- Step 2: Your data ------------------------------------------------------

export function validateDataFile(file: File): string | null {
  if (!/\.(csv|xlsx)$/i.test(file.name)) return 'Use a .csv or .xlsx file';
  if (file.size > DATA_FILE_MAX_BYTES)
    return 'This file is over 5 MB. Split it and upload each part.';
  if (file.size === 0) return 'This file is empty';
  return null;
}

// ---- Step 3: Team -----------------------------------------------------------

const EMAIL = z.email();

export const TEAM_MESSAGES = {
  invalid: 'Enter a valid email',
  duplicate: "You've already added this email",
  self: "That's you; you're already the owner",
  none: 'Add at least one email, or skip for now',
} as const;

/** Rows with an empty email are ignored, so people can leave spare rows blank. */
export function makeTeamSchema(ownEmail: string | null) {
  const own = ownEmail?.trim().toLowerCase() ?? '';
  return z
    .object({
      invites: z.array(z.object({ email: z.string().trim(), role: z.enum(INVITE_ROLE_VALUES) })),
    })
    .superRefine(({ invites }, ctx) => {
      const seen = new Set<string>();
      let filled = 0;
      invites.forEach(({ email }, index) => {
        if (!email) return;
        filled += 1;
        const path = ['invites', index, 'email'];
        const key = email.toLowerCase();
        if (!EMAIL.safeParse(email).success) {
          ctx.addIssue({ code: 'custom', path, message: TEAM_MESSAGES.invalid });
        } else if (key === own) {
          ctx.addIssue({ code: 'custom', path, message: TEAM_MESSAGES.self });
        } else if (seen.has(key)) {
          ctx.addIssue({ code: 'custom', path, message: TEAM_MESSAGES.duplicate });
        }
        seen.add(key);
      });
      if (filled === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['invites', 0, 'email'],
          message: TEAM_MESSAGES.none,
        });
      }
    })
    .transform(({ invites }) => ({
      invites: invites
        .filter((i) => i.email)
        .map((i) => ({ email: i.email.toLowerCase(), role: i.role })),
    }));
}
export type TeamStepInput = z.input<ReturnType<typeof makeTeamSchema>>;
export type TeamStepValues = z.output<ReturnType<typeof makeTeamSchema>>;
