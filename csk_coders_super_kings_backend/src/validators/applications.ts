import { z } from 'zod';
import { paginationQuery } from '../lib/pagination';
import { APPLICATION_STATUSES, FLAG_ACTIONS, FOUND_BY } from '../models/Application';
import { DISCOVERY_SOURCES } from '../models/DiscoveryEvent';

// strictObject: unknown keys (e.g. a merchantId in the body) are rejected, never trusted.
const uuid = (msg: string) => z.uuid(msg);
const money = z.number('Enter an amount').min(0, 'Cannot be negative').max(99_999_999_999).transform((n) => Math.round(n * 100) / 100);
const seats = z.number('Enter a number').int('Whole seats only').min(1, 'At least 1 seat').max(100_000, 'At most 100,000 seats');
const plan = z.string().trim().min(1).max(60);

export const listApplicationsQuery = paginationQuery.extend({
  status: z.enum(APPLICATION_STATUSES).optional(),
  foundBy: z.enum(FOUND_BY).optional(),
  q: z.string().trim().max(100).optional(),
});
export type ListApplicationsQuery = z.infer<typeof listApplicationsQuery>;

export const applicationIdParams = z.object({ id: uuid('Invalid app id') });

export const approveBody = z.strictObject({
  ownerUserId: uuid('Choose an owner'),
  plan: plan.optional(),
  seats: seats.optional(),
  yearlyCost: money.optional(),
});
export type ApproveInput = z.infer<typeof approveBody>;

export const createApplicationBody = approveBody.extend({
  name: z.string().trim().min(1, 'Name is required').max(120),
  category: z.string().trim().max(60).optional(),
});
export type CreateApplicationInput = z.infer<typeof createApplicationBody>;

export const flagBody = z
  .strictObject({
    action: z.enum(FLAG_ACTIONS, 'Choose block or replace'),
    alternativeAppId: uuid('Invalid app id').optional(),
    note: z.string().trim().max(300).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.action === 'REPLACE' && !v.alternativeAppId) {
      ctx.addIssue({ code: 'custom', path: ['alternativeAppId'], message: 'Choose the approved app to move to' });
    }
  });
export type FlagInput = z.infer<typeof flagBody>;

export const askOwnerBody = z.strictObject({
  ownerUserId: uuid('Choose an owner'),
  note: z.string().trim().max(300).optional(),
});
export type AskOwnerInput = z.infer<typeof askOwnerBody>;

export const discoveriesBody = z.strictObject({
  events: z
    .array(
      z.strictObject({
        source: z.enum(DISCOVERY_SOURCES),
        provider: z.enum(['google', 'microsoft']).optional(),
        name: z.string().trim().min(1).max(200),
        email: z.email('Invalid email').max(254).optional(),
        amount: money.optional(),
        occurredAt: z.iso.datetime({ offset: true }).transform((s) => new Date(s)),
        ref: z.string().trim().min(1).max(120),
      }),
    )
    .min(1, 'Send at least one event')
    .max(1000, 'Send at most 1,000 events at a time'),
});
export type DiscoveriesInput = z.infer<typeof discoveriesBody>;
