import { z } from 'zod';

export const LICENCE_FILTERS = ['unassigned', 'idle'] as const;

/** unassigned = apps with paid-but-not-given seats; idle = apps with many given-but-unused seats. */
export const poolQuery = z.object({ filter: z.enum(LICENCE_FILTERS).optional() });

export const subscriptionIdParams = z.object({ subscriptionId: z.uuid('Invalid subscription id') });

export const reassignBody = z.strictObject({
  count: z.number().int('Use a whole number').min(1, 'Give at least 1 seat').max(100000, 'That is too many seats'),
});

/** Only "reduce quantity" ideas can be raised from the Licences screen. */
export const createRecommendationBody = z.strictObject({
  kind: z.literal('REDUCE_QUANTITY'),
  appId: z.uuid('Invalid app id'),
  count: z.number().int('Use a whole number').min(1, 'Reduce by at least 1 seat').max(100000, 'That is too many seats'),
});

export type PoolQuery = z.infer<typeof poolQuery>;
export type CreateRecommendationInput = z.infer<typeof createRecommendationBody>;
