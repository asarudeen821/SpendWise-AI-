import { formatDate } from '@/lib/formatDate';
import type {
  ApprovalComment,
  ApprovalDetail,
  ApprovalGroup,
  ApprovalStep,
  ApprovalSummary,
  ApprovalsResponse,
  StepKey,
} from './approvals';

// The real API and the mock both land here. The real one sends mine/changes/others/closed, the amount as
// `amount`, people as { id, name } and steps as APP_OWNER; the screen wants the shapes in approvals.ts.
// Each mapping accepts either spelling, so one function serves both.

type Person = string | { id?: string; name: string } | null | undefined;
const nameOf = (p: Person): string | null => (typeof p === 'string' ? p : (p?.name ?? null));

const TO_GROUP: Record<string, ApprovalGroup> = {
  mine: 'waiting-on-you',
  changes: 'changes-requested',
  others: 'someone-else',
  closed: 'closed',
};
export const toGroup = (g: string): ApprovalGroup => TO_GROUP[g] ?? (g as ApprovalGroup);

/** What the real API's `group` query wants. */
export const FROM_GROUP: Record<ApprovalGroup, string> = {
  'waiting-on-you': 'mine',
  'changes-requested': 'changes',
  'someone-else': 'others',
  closed: 'closed',
};

const GROUP_ORDER: ApprovalGroup[] = [
  'waiting-on-you',
  'changes-requested',
  'someone-else',
  'closed',
];

interface RawSummary {
  id: string;
  ref: string;
  title: string;
  saving?: number;
  amount?: number;
  group: string;
  statusLabel: string;
}

function summary(r: RawSummary): ApprovalSummary {
  return {
    id: r.id,
    ref: r.ref,
    title: r.title,
    saving: r.saving ?? r.amount ?? 0,
    group: toGroup(r.group),
    statusLabel: r.statusLabel,
  };
}

export interface RawList {
  items: RawSummary[];
  counts: Record<string, number>;
}

export function normalizeList(raw: RawList): ApprovalsResponse {
  const counts = Object.fromEntries(GROUP_ORDER.map((g) => [g, 0])) as ApprovalsResponse['counts'];
  for (const [k, n] of Object.entries(raw.counts)) counts[toGroup(k)] = n;
  const items = raw.items
    .map(summary)
    .sort(
      (a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || b.saving - a.saving,
    );
  return { items, counts };
}

const STEP_LABEL: Record<StepKey, string> = {
  suggested: 'Suggested',
  'app-owner': 'App owner',
  finance: 'Finance',
  procurement: 'Procurement',
  done: 'Done',
};
const toKey = (s: string): StepKey => s.toLowerCase().replace('_', '-') as StepKey;

const STATUS: Record<string, ApprovalDetail['status']> = {
  IN_APPROVAL: 'open',
  CHANGES_REQUESTED: 'changes',
  REJECTED: 'rejected',
  APPROVED: 'approved',
};

const ACTION: Record<string, ApprovalComment['action']> = {
  APPROVE: 'approved',
  REQUEST_CHANGES: 'requested-changes',
  REJECT: 'rejected',
  RESUBMIT: 'resubmitted',
};

interface RawStep {
  key?: string;
  step?: string;
  label: string;
  state: ApprovalStep['state'];
  person?: Person;
  isYou?: boolean;
}
interface RawComment {
  id: string;
  by?: string;
  actor?: Person;
  role?: string;
  step?: string;
  at: string;
  text?: string;
  note?: string | null;
  action?: ApprovalComment['action'];
  decision?: string;
}
interface RawPerson {
  by: Person;
  note?: string;
  reason?: string;
}

export interface RawDetail extends RawSummary {
  status: string;
  suggestedBy: string;
  suggestedFor: Person;
  steps: RawStep[];
  whatChanges: string;
  when: string;
  affected: string;
  comments: RawComment[];
  yourTurn: boolean;
  canResubmit: boolean;
  nextApprover: { name?: string; role?: string; label?: string } | null;
  changesRequest: (RawPerson & { note: string }) | null;
  rejection: (RawPerson & { reason: string }) | null;
}

export function normalizeDetail(r: RawDetail): ApprovalDetail {
  return {
    ...summary(r),
    status: STATUS[r.status] ?? (r.status as ApprovalDetail['status']),
    suggestedBy: r.suggestedBy,
    suggestedFor: nameOf(r.suggestedFor),
    steps: r.steps.map((s) => {
      const key = toKey(s.key ?? s.step ?? '');
      return {
        key,
        label: s.label,
        state: s.state,
        // The real API names a person only on the app-owner step; finance and procurement are a whole role
        person: nameOf(s.person) ?? (s.state === 'current' ? s.label : null),
        isYou: s.isYou ?? (s.state === 'current' && r.yourTurn),
      };
    }),
    whatChanges: r.whatChanges,
    when: r.when.replace(/\d{4}-\d{2}-\d{2}/, (d) => formatDate(d)),
    affected: r.affected,
    comments: r.comments.map((c) => ({
      id: c.id,
      by: c.by ?? nameOf(c.actor) ?? 'SpendWise',
      role: c.role ?? (c.step ? STEP_LABEL[toKey(c.step)] : ''),
      at: c.at,
      text: c.text ?? c.note ?? '',
      action: c.action ?? ACTION[c.decision ?? ''] ?? 'comment',
    })),
    yourTurn: r.yourTurn,
    canResubmit: r.canResubmit,
    nextApprover: r.nextApprover
      ? { name: r.nextApprover.name ?? '', role: r.nextApprover.label ?? r.nextApprover.role ?? '' }
      : null,
    changesRequest: r.changesRequest
      ? { by: nameOf(r.changesRequest.by) ?? 'Someone', note: r.changesRequest.note }
      : null,
    rejection: r.rejection
      ? { by: nameOf(r.rejection.by) ?? 'Someone', reason: r.rejection.reason }
      : null,
  };
}
