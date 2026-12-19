import { z } from 'zod';
import { RECOMMENDATION_ACTIONS, RECOMMENDATION_STATUSES } from '../models/Recommendation';

/** "reduce-quantity", "REDUCE_QUANTITY" and "Reduce_quantity" all mean the same action. */
const normalise = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase().replace(/-/g, '_') : v);

export const recommendationIdParams = z.object({ id: z.uuid('Invalid idea id') });

export const listRecommendationsQuery = z.object({
  type: z.preprocess(normalise, z.enum(RECOMMENDATION_ACTIONS, 'Unknown type')).optional(),
  status: z.preprocess(normalise, z.enum(RECOMMENDATION_STATUSES, 'Unknown status')).default('OPEN'),
  limit: z.coerce.number().int().min(1, 'Limit must be 1 to 100').max(100, 'Limit must be 1 to 100').default(25),
  cursor: z.string().max(300).optional(),
});

/** Setting an idea aside: the reason is optional. */
export const dismissBody = z.strictObject({ reason: z.string().trim().max(500, 'Keep the reason under 500 characters').optional() });

export type ListRecommendationsQuery = z.infer<typeof listRecommendationsQuery>;
