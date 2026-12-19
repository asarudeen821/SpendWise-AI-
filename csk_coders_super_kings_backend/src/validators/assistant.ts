import { z } from 'zod';
import { paginationQuery } from '../lib/pagination';

export const QUESTION_MAX = 500;

export const askBody = z.strictObject({
  conversationId: z.uuid('Invalid conversation id').optional(),
  question: z
    .string('Type a question')
    .trim()
    .min(1, 'Type a question')
    .max(QUESTION_MAX, `Keep the question under ${QUESTION_MAX} characters`),
});

export const conversationIdParams = z.object({ id: z.uuid('Invalid conversation id') });

export const listConversationsQuery = paginationQuery;

/** helpful: null clears an earlier answer (the screen's Undo). */
export const feedbackBody = z.strictObject({
  messageId: z.uuid('Invalid message id'),
  helpful: z.boolean('Say whether the answer helped').nullable(),
});

export type AskBody = z.infer<typeof askBody>;
export type FeedbackBody = z.infer<typeof feedbackBody>;
