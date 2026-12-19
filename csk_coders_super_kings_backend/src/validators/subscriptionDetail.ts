import { z } from 'zod';

export const subscriptionIdParams = z.object({ id: z.uuid('Invalid subscription id') });

export const usageQuery = z.object({
  months: z.coerce.number().int().min(1, 'Use 1 to 24').max(24, 'Use 1 to 24').default(12),
});

export const SEAT_STATUSES = ['active', 'idle', 'left'] as const;
export type SeatStatus = (typeof SEAT_STATUSES)[number];

export const seatsQuery = z.object({
  status: z.enum(SEAT_STATUSES).optional(),
  limit: z.coerce.number().int().min(1, 'Use 1 to 100').max(100, 'Use 1 to 100').default(25),
  cursor: z.string().max(500).optional(),
});

// strictObject: unknown keys (such as cost or merchantId) are rejected, never trusted.
export const updateSubscriptionBody = z
  .strictObject({
    ownerUserId: z.uuid('Invalid owner id').nullable().optional(),
    plan: z.string().trim().min(1, 'Plan is required').max(100).optional(),
    seatsPaid: z.number('Enter a number').int('Whole seats only').min(1, 'At least 1 seat').max(1_000_000).optional(),
    renewalDate: z.iso.date('Use YYYY-MM-DD').nullable().optional(),
    departmentId: z.uuid('Invalid department id').nullable().optional(),
    /** Cancelling means it will not renew; Cancelled is final. Approving a new app is done from Applications. */
    status: z.enum(['ACTIVE', 'CANCELLING', 'CANCELLED'], 'Choose active, cancelling or cancelled').optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Provide at least one field to change' });

export type UsageQuery = z.infer<typeof usageQuery>;
export type SeatsQuery = z.infer<typeof seatsQuery>;
export type UpdateSubscriptionInput = z.infer<typeof updateSubscriptionBody>;

export const seatParams = z.object({ id: z.uuid('Invalid subscription id'), seatId: z.uuid('Invalid seat id') });
export const reassignSeatBody = z.strictObject({ personId: z.uuid('Choose someone') });
