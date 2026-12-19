import { z } from 'zod';
import { RENEWAL_CHOICES } from '../models/RenewalDecision';
import { RENEWAL_STATUS_FILTERS, RENEWAL_WINDOWS } from '../services/renewals/renewals.service';

const windowField = z.enum(RENEWAL_WINDOWS, 'Use 30, 60, 90 or all').default('60');

export const renewalsListQuery = z.strictObject({
  window: windowField,
  status: z.enum(RENEWAL_STATUS_FILTERS, 'Use needs_decision or being_approved').optional(),
  app: z.uuid('Invalid app id').optional(),
  limit: z.coerce.number('Use a number').int('Use a whole number').min(1, 'Limit must be 1 to 100').max(100, 'Limit must be 1 to 100').default(25),
  cursor: z.string().max(300).optional(),
});

export const renewalsIcsQuery = z.strictObject({ window: windowField });

export const renewalIdParams = z.object({ id: z.uuid('Invalid renewal id') });

export const renewalDecisionBody = z.strictObject({
  choice: z.enum(RENEWAL_CHOICES, 'Choose RENEW, CHANGE or CANCEL'),
  seats: z.number('Use a number').int('Use a whole number').min(1, 'Keep at least 1 seat').max(1_000_000, 'Too many seats').optional(),
  note: z.string().trim().max(500, 'Use at most 500 characters').optional().transform((v) => (v ? v : undefined)),
});

export type RenewalsListQuery = z.infer<typeof renewalsListQuery>;
export type RenewalDecisionBody = z.infer<typeof renewalDecisionBody>;
