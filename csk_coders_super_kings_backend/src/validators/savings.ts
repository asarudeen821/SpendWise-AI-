import { z } from 'zod';
import { paginationQuery } from '../lib/pagination';
import { SAVING_STATUSES, SAVING_TYPES } from '../models/Saving';

export const savingIdParams = z.object({ id: z.uuid('Invalid saving id') });

export const listSavingsQuery = paginationQuery.extend({
  status: z.enum(SAVING_STATUSES).optional(),
  type: z.enum(SAVING_TYPES).optional(),
  appId: z.uuid('Invalid app id').optional(),
});

const note = z.string().trim().max(1000, 'Keep the note under 1000 characters');

/** Approving / implementing: the note is optional. */
export const approveBody = z.strictObject({ note: note.optional() });

/** Rejecting needs a reason that the owner can read. */
export const rejectBody = z.strictObject({ note: note.min(3, 'Say why it is being rejected') });

export type ListSavingsQuery = z.infer<typeof listSavingsQuery>;
