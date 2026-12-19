import { z } from 'zod';
import { paginationQuery } from '../lib/pagination';

// strictObject: unknown keys (e.g. a merchantId in the body) are rejected, never trusted.
const name = z.string().trim().min(1, 'Name is required').max(200);
const category = z.string().trim().max(100).nullable();
const id = z.uuid('Invalid id').nullable();
const status = z.enum(['ACTIVE', 'TRIAL', 'RETIRED']);
const annualCost = z.number('Enter an amount').min(0, 'Cannot be negative').max(99_999_999_999).transform((n) => Math.round(n * 100) / 100);
const seats = z.number('Enter a number').int('Whole seats only').min(0, 'Cannot be negative').max(1_000_000);
const renewalDate = z.iso.date('Use YYYY-MM-DD').nullable();

export const createAppBody = z.strictObject({
  name,
  category: category.optional(),
  vendorId: id.optional(),
  ownerUserId: id.optional(),
  status: status.optional(),
  annualCost: annualCost.optional(),
  seatsPurchased: seats.optional(),
  seatsUsed: seats.optional(),
  renewalDate: renewalDate.optional(),
});

export const updateAppBody = z
  .strictObject({
    name: name.optional(),
    category: category.optional(),
    vendorId: id.optional(),
    ownerUserId: id.optional(),
    status: status.optional(),
    annualCost: annualCost.optional(),
    seatsPurchased: seats.optional(),
    seatsUsed: seats.optional(),
    renewalDate: renewalDate.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field to update' });

export const appIdParams = z.object({ id: z.uuid('Invalid app id') });

export const listAppsQuery = paginationQuery.extend({
  status: status.optional(),
  vendorId: z.uuid('Invalid vendor id').optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

export type CreateAppInput = z.infer<typeof createAppBody>;
export type UpdateAppInput = z.infer<typeof updateAppBody>;
export type ListAppsQuery = z.infer<typeof listAppsQuery>;
