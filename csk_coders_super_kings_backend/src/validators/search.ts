import { z } from 'zod';

// strictObject: unknown keys (e.g. a merchantId) are rejected, never trusted.
export const searchQuery = z.strictObject({
  q: z
    .string('Type at least 2 characters')
    .trim()
    .min(2, 'Type at least 2 characters')
    .max(80, 'Keep the search to 80 characters or fewer'),
});

export type SearchQuery = z.infer<typeof searchQuery>;
