import { z } from 'zod';

export const PEOPLE_FILTERS = ['unused', 'left_with_seats', 'moved', 'inactive30'] as const;

export const peopleListQuery = z.strictObject({
  filter: z.enum(PEOPLE_FILTERS, 'Use unused, left_with_seats, moved or inactive30').optional(),
  search: z.string().trim().max(100, 'Use at most 100 characters').optional().transform((v) => (v ? v : undefined)),
  limit: z.coerce.number('Use a number').int('Use a whole number').min(1, 'Limit must be 1 to 100').max(100, 'Limit must be 1 to 100').default(25),
  cursor: z.string().max(300).optional(),
});

export const unmatchedQuery = z.strictObject({
  limit: z.coerce.number().int().min(1, 'Limit must be 1 to 100').max(100, 'Limit must be 1 to 100').default(25),
  cursor: z.string().max(300).optional(),
});

export const personIdParams = z.object({ id: z.uuid('Invalid person id') });

const ids = (what: string) =>
  z.array(z.uuid(`Invalid ${what} id`)).min(1, `Choose at least 1 ${what}`).max(50, `Choose at most 50 at a time`)
    .transform((v) => [...new Set(v)]);

export const fromPersonBody = z.strictObject({ subscriptionIds: ids('subscription') });
export const undoFromPersonBody = z.strictObject({ approvalIds: ids('approval') });

export type PeopleListQuery = z.infer<typeof peopleListQuery>;
export type UnmatchedQuery = z.infer<typeof unmatchedQuery>;
