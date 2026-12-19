import { z } from 'zod';

/** Optional whole number typed into a text box ("" = not given). */
const optionalWhole = (message: string, min: number, max: number) =>
  z
    .string()
    .trim()
    .refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) >= min && Number(v) <= max), message);

const optionalRupees = z
  .string()
  .trim()
  .refine(
    (v) =>
      v === '' || (!Number.isNaN(Number(v.replace(/,/g, ''))) && Number(v.replace(/,/g, '')) >= 0),
    'Enter the yearly cost in rupees',
  );

/** Approve: who owns it, and optionally the plan, seats and yearly cost of the new subscription. */
export const approveSchema = z.object({
  ownerUserId: z.string().min(1, 'Choose who owns this app'),
  plan: z.string().trim().max(60, 'Keep the plan name under 60 characters'),
  seats: optionalWhole('Enter a number of seats from 1 to 100,000', 1, 100_000),
  yearlyCost: optionalRupees,
});
export type ApproveValues = z.infer<typeof approveSchema>;

/** Add an app that isn't in the list yet: approved straight away. */
export const addApplicationSchema = approveSchema.extend({
  name: z
    .string()
    .trim()
    .min(1, 'Enter the app name')
    .max(120, 'Keep the name under 120 characters'),
  category: z.string().trim().max(60, 'Keep the category under 60 characters'),
});
export type AddApplicationValues = z.infer<typeof addApplicationSchema>;

export const blockSchema = z
  .object({
    action: z.enum(['BLOCK', 'REPLACE']),
    alternativeAppId: z.string(),
    note: z.string().trim().max(300, 'Keep the note under 300 characters'),
  })
  .refine((v) => v.action === 'BLOCK' || v.alternativeAppId !== '', {
    path: ['alternativeAppId'],
    message: 'Choose the approved app people should move to',
  });
export type BlockValues = z.infer<typeof blockSchema>;

export const askOwnerSchema = z.object({
  ownerUserId: z.string().min(1, 'Choose who should review it'),
  note: z.string().trim().max(300, 'Keep the note under 300 characters'),
});
export type AskOwnerValues = z.infer<typeof askOwnerSchema>;

/** Form strings to the API's optional numbers. */
export const toNumber = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(/,/g, '')));
