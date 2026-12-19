import { api } from './api';
import {
  FROM_GROUP,
  normalizeDetail,
  normalizeList,
  type RawDetail,
  type RawList,
} from './approvalsNormalize';

export type ApprovalGroup = 'waiting-on-you' | 'changes-requested' | 'someone-else' | 'closed';
export type StepKey = 'suggested' | 'app-owner' | 'finance' | 'procurement' | 'done';

export interface ApprovalStep {
  key: StepKey;
  label: string;
  state: 'done' | 'current' | 'next';
  /** Who has to act on a current step. */
  person: string | null;
  isYou: boolean;
}

export interface ApprovalSummary {
  id: string;
  /** e.g. APR-1042 */
  ref: string;
  title: string;
  /** Rupees a year. */
  saving: number;
  group: ApprovalGroup;
  /** e.g. "Waiting on you" or "Done · task created". */
  statusLabel: string;
}

export interface ApprovalsResponse {
  items: ApprovalSummary[];
  /** For every group, whatever group is asked for. */
  counts: Record<ApprovalGroup, number>;
}

export interface ApprovalComment {
  id: string;
  by: string;
  role: string;
  /** ISO date. */
  at: string;
  text: string;
  action: 'approved' | 'requested-changes' | 'rejected' | 'resubmitted' | 'comment';
}

export interface ApprovalDetail extends ApprovalSummary {
  status: 'open' | 'changes' | 'rejected' | 'approved';
  suggestedBy: string;
  suggestedFor: string | null;
  steps: ApprovalStep[];
  whatChanges: string;
  when: string;
  affected: string;
  comments: ApprovalComment[];
  /** It is this person's step: they see the note field and the three buttons. */
  yourTurn: boolean;
  /** The owner (or an admin) may revise and resubmit. */
  canResubmit: boolean;
  nextApprover: { name: string; role: string } | null;
  changesRequest: { by: string; note: string } | null;
  rejection: { by: string; reason: string } | null;
}

export interface Decision {
  approval: ApprovalDetail;
  /** One sentence for the toast. */
  message: string;
}

export const getApprovals = async (group?: ApprovalGroup) =>
  normalizeList(await api<RawList>(`/approvals${group ? `?group=${FROM_GROUP[group]}` : ''}`));
export const getApproval = async (id: string) =>
  normalizeDetail(await api<RawDetail>(`/approvals/${id}`));

type Action = 'approve' | 'request-changes' | 'reject' | 'resubmit';

/** One sentence for the toast, when the server doesn't send one. */
function messageFor(action: Action, a: ApprovalDetail): string {
  switch (action) {
    case 'approve':
      return a.status === 'approved'
        ? 'Approved. An execution task was created'
        : `Approved. Now with ${a.steps.find((s) => s.state === 'current')?.label ?? 'the next step'}`;
    case 'request-changes':
      return `Sent back to ${a.suggestedFor ?? 'the owner'} for changes`;
    case 'reject':
      return 'Rejected and closed';
    case 'resubmit':
      return 'Sent again for approval';
  }
}

/** The mock answers { approval, message }; the real API answers the approval itself. */
async function decide(
  id: string,
  action: Action,
  body: { note?: string; reason?: string; changes?: string },
): Promise<Decision> {
  const raw = await api<{ approval: RawDetail; message: string } | RawDetail>(
    `/approvals/${id}/${action}`,
    { method: 'POST', body },
  );
  if ('approval' in raw) return { approval: normalizeDetail(raw.approval), message: raw.message };
  const approval = normalizeDetail(raw);
  return { approval, message: messageFor(action, approval) };
}

export const approve = (id: string, note?: string) => decide(id, 'approve', { note });
export const requestChanges = (id: string, note: string) => decide(id, 'request-changes', { note });
export const reject = (id: string, reason: string) => decide(id, 'reject', { reason });
export const resubmit = (id: string, note?: string) => decide(id, 'resubmit', { changes: note });
