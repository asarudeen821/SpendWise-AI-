import { z } from 'zod';
import { paginationQuery } from '../lib/pagination';

export const APPROVAL_GROUPS = ['mine', 'changes', 'others', 'closed'] as const;
export type ApprovalGroup = (typeof APPROVAL_GROUPS)[number];

export const approvalIdParams = z.object({ id: z.uuid('Invalid approval id') });

export const listApprovalsQuery = paginationQuery.extend({ group: z.enum(APPROVAL_GROUPS).optional() });

/** Send ideas for approval. The company comes from X-Merchant-Id, never from the body. */
export const createApprovalsBody = z.strictObject({
  recommendationIds: z.array(z.uuid('Invalid idea id')).min(1, 'Choose at least one idea').max(50, 'Send up to 50 at a time'),
});

const text = z.string().trim().max(1000, 'Keep it under 1000 characters');

/** Approving: a note is optional. */
export const approveBody = z.strictObject({ note: text.optional() });
/** Asking for changes: the owner has to be told what to change. */
export const requestChangesBody = z.strictObject({ note: text.min(3, 'Say what needs to change') });
/** Rejecting: closes the idea, so the reason is required. */
export const rejectBody = z.strictObject({ reason: text.min(3, 'Say why it is being rejected') });
/** Resubmitting: what was changed, if anything. */
export const resubmitBody = z.strictObject({ changes: text.optional() });

export type ListApprovalsQuery = z.infer<typeof listApprovalsQuery>;
