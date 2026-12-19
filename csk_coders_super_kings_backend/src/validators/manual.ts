import { z } from 'zod';
import { MANUAL_KINDS } from '../services/manualEntry.service';

export const manualParams = z.object({ kind: z.enum(MANUAL_KINDS, 'Unknown kind of record') }).strict();

const value = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);

export const checkBody = z.object({ fields: z.record(z.string().max(60), value) }).strict();

export const saveBody = checkBody.extend({ duplicateAction: z.enum(['merge', 'separate']).optional() }).strict();

export const catalogueQuery = z.object({ q: z.string().trim().max(100).default('') }).strict();

export const lookupQuery = z.object({ email: z.string().trim().toLowerCase().max(254) }).strict();

const cycle = z
  .string()
  .transform((s) => s.toUpperCase())
  .pipe(z.enum(['MONTHLY', 'YEARLY'], 'Choose monthly or yearly'));

export const pricesBody = z
  .array(
    z.object({
      id: z.uuid('Invalid subscription id'),
      pricePerSeat: z.number('Enter the price').gt(0, 'Enter a price more than 0').max(99_999_999),
      billingCycle: cycle,
    }).strict(),
  )
  .min(1, 'Send at least one price')
  .max(200, 'Send 200 prices or fewer');
