import { z } from 'zod';
import { BILLING_CYCLES, SUBSCRIPTION_SOURCES, SUBSCRIPTION_STATUSES } from '../models/Subscription';

export const SUBSCRIPTION_FILTERS = ['renew60', 'lowUse', 'notApproved', 'needsLook', 'overlap'] as const;
export const SUBSCRIPTION_SORTS = ['cost', 'renewal', 'name'] as const;
export type SubscriptionFilter = (typeof SUBSCRIPTION_FILTERS)[number];
export type SubscriptionSort = (typeof SUBSCRIPTION_SORTS)[number];

/** What the list and the CSV both accept; the CSV ignores limit and cursor. */
export const subscriptionFilterQuery = z.object({
  search: z.string().trim().min(1).max(100).optional(),
  filter: z.enum(SUBSCRIPTION_FILTERS).optional(),
  /** A department id or its name. */
  dept: z.string().trim().min(1).max(100).optional(),
  owner: z.uuid('Invalid owner id').optional(),
  /** Cancelled subscriptions are hidden unless asked for. */
  status: z.enum(SUBSCRIPTION_STATUSES).optional(),
  sort: z.enum(SUBSCRIPTION_SORTS).default('cost'),
  /** Cost starts with the biggest, renewal with the soonest, name with A. */
  dir: z.enum(['asc', 'desc']).optional(),
});

export const listSubscriptionsQuery = subscriptionFilterQuery.extend({
  limit: z.coerce.number().int().min(1, 'Use 1 to 100').max(100, 'Use 1 to 100').default(25),
  cursor: z.string().max(500).optional(),
});

const money = (label: string) =>
  z.number(`Enter ${label}`).min(0, 'Cannot be negative').max(99_999_999_999).transform((n) => Math.round(n * 100) / 100);

// strictObject: unknown keys (such as a merchantId) are rejected, never trusted.
export const createSubscriptionBody = z.strictObject({
  name: z.string().trim().min(1, 'Name is required').max(200),
  vendor: z.string().trim().min(1, 'Vendor is required').max(200),
  plan: z.string().trim().min(1, 'Plan is required').max(100),
  seatsPaid: z.number('Enter a number').int('Whole seats only').min(1, 'At least 1 seat').max(1_000_000),
  pricePerSeat: money('a price'),
  billingCycle: z.enum(BILLING_CYCLES),
  renewalDate: z.iso.date('Use YYYY-MM-DD').nullable().optional(),
  ownerUserId: z.uuid('Invalid owner id').nullable().optional(),
  departmentId: z.uuid('Invalid department id').nullable().optional(),
  status: z.enum(['ACTIVE', 'NOT_APPROVED']).optional(),
  source: z.enum(SUBSCRIPTION_SOURCES).optional(),
  /** Stored by the contracts module (Module 17); for now only the name is noted in the audit log. */
  contractFileName: z.string().trim().max(255).optional(),
});

export const bulkSubscriptionsBody = z
  .strictObject({
    ids: z.array(z.uuid('Invalid id')).min(1, 'Choose at least one app').max(200, 'Up to 200 at a time'),
    ownerUserId: z.uuid('Invalid owner id').nullable().optional(),
    departmentId: z.uuid('Invalid department id').nullable().optional(),
  })
  .refine((v) => v.ownerUserId !== undefined || v.departmentId !== undefined, { message: 'Choose an owner or a department' });

export type ListSubscriptionsQuery = z.infer<typeof listSubscriptionsQuery>;
export type SubscriptionFilters = z.infer<typeof subscriptionFilterQuery>;
export type CreateSubscriptionInput = z.infer<typeof createSubscriptionBody>;
export type BulkSubscriptionsInput = z.infer<typeof bulkSubscriptionsBody>;
