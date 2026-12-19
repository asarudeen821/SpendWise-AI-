import { z } from 'zod';

export const USAGE_PERIODS = ['30d', '90d', '6m', '12m'] as const;
export type UsagePeriod = (typeof USAGE_PERIODS)[number];

/** Filters every usage endpoint accepts; they combine. */
const filters = {
  period: z.enum(USAGE_PERIODS, 'Use 30d, 90d, 6m or 12m').default('6m'),
  dept: z.uuid('Invalid team id').optional(),
  app: z.string().trim().max(100, 'Use at most 100 characters').optional()
    .transform((v) => (v ? v : undefined)),
};

export const usageQuery = z.strictObject(filters);

export const usageAppsQuery = z.strictObject({
  ...filters,
  order: z.enum(['asc', 'desc'], 'Use asc or desc').default('desc'),
  limit: z.coerce.number('Use a number').int('Use a whole number').min(1, 'At least 1').max(20, 'At most 20').default(5),
});

const day = z.iso.date('Use a date like 2026-12-07');

export const usageEventsBody = z.strictObject({
  events: z
    .array(
      z.strictObject({
        email: z.email('Invalid email').max(254),
        app: z.string().trim().min(1, 'App name is required').max(200),
        day,
        actions: z.number().int('Use a whole number').min(1).max(100000).optional(),
      }),
    )
    .min(1, 'Send at least 1 event')
    .max(5000, 'Send at most 5,000 events at a time'),
});

export type UsageQuery = z.infer<typeof usageQuery>;
export type UsageAppsQuery = z.infer<typeof usageAppsQuery>;
export type UsageEventsBody = z.infer<typeof usageEventsBody>;
export type UsageEventInput = UsageEventsBody['events'][number];
