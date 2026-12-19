import { z } from 'zod';
import { paginationQuery } from '../lib/pagination';

// strictObject: unknown keys (e.g. a merchantId in the body) are rejected, never trusted.

/** A real calendar date as 'YYYY-MM-DD'. */
const isoDate = (label: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `Enter the ${label} as YYYY-MM-DD`)
    .refine((s) => {
      const d = new Date(`${s}T00:00:00Z`);
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
    }, `Enter a real ${label}`);

const noticeDays = z.coerce
  .number()
  .int('Notice period is a whole number of days')
  .min(0, 'Notice period cannot be negative')
  .max(365, 'Notice period is at most 365 days');
const value = z.coerce
  .number()
  .min(0, 'Value cannot be negative')
  .max(999_999_999_999.99, 'Value is too large');
const reference = z.string().trim().min(1, 'Name is required').max(200, 'Keep the name under 200 characters');
const reviewClause = z.string().trim().max(2000, 'Keep the clause under 2,000 characters');

export const CONTRACT_FILTERS = ['notice30', 'autoRenew', 'missingDocument', 'decideNow', 'inApproval'] as const;
export type ContractFilter = (typeof CONTRACT_FILTERS)[number];

export const listContractsQuery = paginationQuery.extend({
  filter: z.enum(CONTRACT_FILTERS, 'Unknown filter').optional(),
  /** Search app, vendor and contract name / PO number. */
  q: z.string().trim().max(100).optional(),
  /** Only the contracts of one subscription (the app page uses this). */
  subscriptionId: z.uuid('Invalid subscription id').optional(),
});

export const createContractBody = z
  .strictObject({
    vendorId: z.uuid('Choose the vendor'),
    appId: z.uuid('Choose the subscription').nullable().optional(),
    reference: reference.nullable().optional(),
    startDate: isoDate('start date'),
    endDate: isoDate('end date'),
    renewalDate: isoDate('renewal date').nullable().optional(),
    noticeDays: noticeDays.default(30),
    value,
    autoRenew: z.boolean().default(false),
    extractedBy: z.enum(['AI', 'MANUAL']).default('MANUAL'),
    reviewClause: reviewClause.nullable().optional(),
  })
  .refine((v) => v.endDate > v.startDate, { path: ['endDate'], message: 'End date must be after the start date' });

export const updateContractBody = z
  .strictObject({
    reference: reference.nullable().optional(),
    startDate: isoDate('start date').optional(),
    endDate: isoDate('end date').optional(),
    renewalDate: isoDate('renewal date').nullable().optional(),
    noticeDays: noticeDays.optional(),
    value: value.optional(),
    autoRenew: z.boolean().optional(),
    reviewClause: reviewClause.nullable().optional(),
    inApproval: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field to update' });

export const contractIdParams = z.object({ id: z.uuid('Invalid contract id') });

export const contractFileQuery = z.object({
  /** json: answer { url, expiresAt } instead of a 302, for pages that open the link themselves. */
  as: z.enum(['redirect', 'json']).default('redirect'),
});

export const fileTokenParams = z.object({ token: z.string().min(10).max(600) });
export const fileDownloadQuery = z.object({ download: z.enum(['0', '1']).optional() });

export type ListContractsQuery = z.infer<typeof listContractsQuery>;
export type CreateContractInput = z.infer<typeof createContractBody>;
export type UpdateContractInput = z.infer<typeof updateContractBody>;

/* ---------- read a contract with AI ---------- */

export const extractJobParams = z.object({ jobId: z.uuid('Invalid reading id') });

/** "Read recently": the last few readings. */
export const listExtractQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(25).default(5),
  cursor: z.string().max(300).optional(),
});

/** POST /api/contracts with { jobId, subscriptionId, fields }: save the contract a reading found (after a person checked it). */
export const fromJobBody = z
  .strictObject({
    jobId: z.uuid('Invalid reading id'),
    subscriptionId: z.uuid('Choose the subscription'),
    fields: z.strictObject({
      vendorName: z.string().trim().min(1, 'Enter the vendor').max(120, 'Keep the vendor under 120 characters'),
      startDate: isoDate('start date'),
      endDate: isoDate('end date'),
      renewalDate: isoDate('renewal date').nullable().optional(),
      noticeDays,
      pricePerSeat: z.coerce
        .number()
        .positive('Price per seat must be more than 0')
        .max(999_999_999.99, 'Price per seat is too large'),
      seats: z.coerce.number().int('Seats is a whole number').min(1, 'Enter at least 1 seat').max(1_000_000, 'Seats is too large'),
      autoRenew: z.boolean(),
      reference: reference.nullable().optional(),
    }),
  })
  .refine((v) => v.fields.endDate > v.fields.startDate, {
    path: ['fields', 'endDate'],
    message: 'End date must be after the start date',
  });

export type FromJobInput = z.infer<typeof fromJobBody>;
