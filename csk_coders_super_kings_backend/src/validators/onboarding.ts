import { z } from 'zod';

// strictObject everywhere: a merchantId (or any unknown key) in a body is rejected, never trusted.

export const updateMerchantBody = z
  .strictObject({
    name: z.string().trim().min(2, 'Enter your company name').max(200).optional(),
    industry: z.string().trim().min(1, 'Choose an industry').max(100).optional(),
    employeeCount: z.number().int('Enter a whole number').min(1, 'Must be at least 1').max(10_000_000).optional(),
    fyStartMonth: z.number().int().min(1, 'Choose a month').max(12, 'Choose a month').optional(),
    currency: z.enum(['INR', 'USD', 'GBP', 'SGD', 'AED'], { error: 'Choose a supported currency' }).optional(),
    brandColour: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Choose a brand colour').optional(),
    timeZone: z.string().trim().min(1, 'Choose a time zone').max(64).optional(),
    onboardingStep: z.number().int().min(1).max(4).optional(), // saved after each step so a refresh resumes
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field to update' });

const MAX_LOGO_BYTES = 400 * 1024;
export const logoBody = z.strictObject({
  dataUrl: z
    .string()
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'Upload a PNG, JPG or WebP image')
    .refine((s) => Buffer.byteLength(s.slice(s.indexOf(',') + 1), 'base64') <= MAX_LOGO_BYTES, 'Logo must be under 400 KB'),
});

export const csvBody = z.strictObject({
  csv: z.string().min(1, 'The file is empty').max(900_000, 'File is too large (900 KB max)'),
  skipInvalid: z.boolean().optional(),
});

export const INVITE_ROLES = ['ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT'] as const;
export const createInvitesBody = z
  .strictObject({
    invites: z
      .array(
        z.strictObject({
          email: z.email('Enter a valid email').transform((e) => e.trim().toLowerCase()),
          role: z.enum(INVITE_ROLES, { error: 'Choose Admin, App owner, Finance or Procurement' }),
        }),
      )
      .min(1, 'Add at least one person')
      .max(20, 'Invite up to 20 people at a time'),
  })
  .refine((b) => new Set(b.invites.map((i) => i.email)).size === b.invites.length, {
    message: 'Each email can only be listed once',
    path: ['invites'],
  });

/** Setup wizard progress: furthest step reached and the steps finished or skipped. */
const wizardStep = z.number().int().min(1).max(4);
export const saveProgressBody = z.strictObject({
  currentStep: wizardStep,
  completed: z.array(wizardStep).max(4),
});
/** "Skip for now" takes no body; anything sent is a mistake. */
export const skipOnboardingBody = z.strictObject({});
export const commitImportBody = z.strictObject({ skipRows: z.array(z.number().int().min(1)).max(20000).default([]) });
export const importIdParams = z.object({ id: z.uuid('Upload the file again') });
export const templateKindParams = z.object({
  kind: z.enum(['subscriptions', 'procurement', 'employees', 'usage', 'invoices', 'people', 'licences'], { error: 'No such template' }),
});


export type SaveProgressInput = z.infer<typeof saveProgressBody>;
export type UpdateMerchantInput = z.infer<typeof updateMerchantBody>;
export type CreateInvitesInput = z.infer<typeof createInvitesBody>;

export const inviteTokenParams = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/, 'Invalid invitation link'),
});

/** Needed only when the person has no account yet. */
export const acceptInviteBody = z.strictObject({
  fullName: z.string().trim().min(1, 'Enter your full name').max(100).optional(),
  password: z.string().min(8, 'Use at least 8 characters').max(200).regex(/\d/, 'Include at least one number').optional(),
});
export type AcceptInviteInput = z.infer<typeof acceptInviteBody>;
