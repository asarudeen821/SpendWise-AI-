import { z } from 'zod';
import { HELP_TYPES } from '../lib/helpContent';
import { paginationQuery } from '../lib/pagination';

export const listArticlesQuery = paginationQuery.extend({
  q: z.string().trim().max(100, 'Keep the search under 100 characters').optional(),
  type: z.enum(HELP_TYPES).optional(),
});

export const articleSlugParams = z.object({
  slug: z.string().max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Invalid article'),
});

export type ListArticlesQuery = z.infer<typeof listArticlesQuery>;
