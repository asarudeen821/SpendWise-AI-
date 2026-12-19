import { z } from 'zod';
import { EVIDENCE_KINDS } from '../models/ExecutionEvidence';
import { TASK_MODES, TASK_STATUSES } from '../models/ExecutionTask';

/** The chips on the screen: open = to do and in progress, waiting = waiting to verify, realised = verified. */
export const STATUS_FILTERS = [...TASK_STATUSES, 'open', 'waiting', 'realised', 'failed'] as const;

const emptyToUndefined = (v: unknown) => (v === '' ? undefined : v);

export const listTasksQuery = z.object({
  status: z.enum(STATUS_FILTERS).optional(),
  mode: z.enum(TASK_MODES).optional(),
  /** A person's id, or "me". */
  assignee: z.union([z.literal('me'), z.uuid('Invalid person id')]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  /** The number of the last task of the previous page. */
  cursor: z.string().regex(/^\d{1,9}$/, 'Invalid cursor').optional(),
});

export const taskIdParams = z.object({ id: z.uuid('Invalid task id') });
export const fileTokenParams = z.object({ token: z.string().min(10).max(2000) });

export const noBody = z.strictObject({});

export const makeManualBody = z.strictObject({ assigneeUserId: z.uuid('Choose a person') });

export const verifyBody = z.strictObject({ vendorCountOk: z.boolean(), inventoryOk: z.boolean() });

/** multipart/form-data: the file is in "file"; these arrive as strings. */
export const evidenceBody = z.object({
  kind: z.enum(EVIDENCE_KINDS, 'Choose invoice, credit note or screenshot'),
  amount: z.preprocess(emptyToUndefined, z.coerce.number('Use a number').min(0, 'The saving cannot be negative').max(1e10).optional()),
});

export type ListTasksQuery = z.infer<typeof listTasksQuery>;
export type EvidenceBody = z.infer<typeof evidenceBody>;
