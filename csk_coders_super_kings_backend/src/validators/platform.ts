import { z } from 'zod';
import { paginationQuery } from '../lib/pagination';

export const MERCHANT_STATUSES = ['ACTIVE', 'TRIAL', 'PAUSED'] as const;
export type MerchantStatus = (typeof MERCHANT_STATUSES)[number];

export const merchantIdParams = z.object({ id: z.uuid('Invalid company id') });

/** GET /platform/merchants: search by company name or slug, filter by status, cursor paging. */
export const listMerchantsQuery = z.strictObject({
  ...paginationQuery.shape,
  search: z
    .string()
    .trim()
    .max(100, 'Search can be at most 100 characters')
    .optional()
    .transform((v) => (v ? v : undefined)),
  status: z.enum(MERCHANT_STATUSES, 'Status must be ACTIVE, TRIAL or PAUSED').optional(),
});
export type ListMerchantsQuery = z.infer<typeof listMerchantsQuery>;

const reason = z
  .string('Reason is required')
  .trim()
  .min(10, 'Reason must be at least 10 characters')
  .max(500, 'Reason can be at most 500 characters');

/** POST /platform/merchants/:id/pause and /resume */
export const reasonBody = z.strictObject({ reason });

/** PATCH /platform/merchants/:id/paused: older alias of pause/resume, now with a reason too. */
export const setPausedBody = z.strictObject({ paused: z.boolean(), reason });
