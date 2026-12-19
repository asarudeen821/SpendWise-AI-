import type { Role } from '@/api/auth';
import type {
  ApprovalComment,
  ApprovalDetail,
  ApprovalGroup,
  ApprovalsResponse,
  ApprovalStep,
  Decision,
  StepKey,
} from '@/api/approvals';
import type { Idea } from '@/api/recommendations';
import { ROLE_LABEL } from '@/lib/roles';
import { MOCK_TODAY } from './subscriptionsData';

/** Who is asking, read from the mock access token. */
export interface Viewer {
  role: Role;
  userId: string;
  name: string;
}

type Stage = 'app-owner' | 'finance' | 'procurement' | 'done';
const STAGES: Stage[] = ['app-owner', 'finance', 'procurement', 'done'];
const STAGE_LABEL: Record<StepKey, string> = {
  suggested: 'Suggested',
  'app-owner': 'App owner',
  finance: 'Finance',
  procurement: 'Procurement',
  done: 'Done',
};
/** The sample people who sit at each step. */
const APPROVER: Record<'finance' | 'procurement', string> = {
  finance: 'Kavya L.',
  procurement: 'Priya N.',
};

interface Stored {
  ref: string;
  title: string;
  saving: number;
  owner: string;
  ownerId: string | null;
  stage: Stage;
  status: ApprovalDetail['status'];
  whatChanges: string;
  when: string;
  affected: string;
  comments: ApprovalComment[];
  changesRequest: ApprovalDetail['changesRequest'];
  rejection: ApprovalDetail['rejection'];
  tasks: number;
}

const said = (n: number, by: string, role: string, at: string, text: string): ApprovalComment => ({
  id: `c${n}`,
  by,
  role,
  at,
  text,
  action: 'approved',
});

const seed = (): Stored[] => [
  {
    ref: 'APR-1042',
    title: 'Move Zoom users to Teams',
    saving: 590_000,
    owner: 'Arun K.',
    ownerId: 'u_arun',
    stage: 'finance',
    status: 'open',
    whatChanges: 'Zoom from 380 to 20 seats',
    when: 'At renewal, 7 Dec 2026',
    affected: '360 people, told 3 days before',
    comments: [
      said(
        1,
        'Arun K.',
        'App owner',
        '2026-12-01',
        'Teams covers our meetings. Keep 20 Zoom seats for client webinars.',
      ),
    ],
    changesRequest: null,
    rejection: null,
    tasks: 0,
  },
  {
    ref: 'APR-1039',
    title: 'Remove 120 leaver seats',
    saving: 570_000,
    owner: 'Vikram R.',
    ownerId: 'u_vikram',
    stage: 'finance',
    status: 'open',
    whatChanges: 'Take 120 seats off 14 apps',
    when: 'This week',
    affected: 'Nobody: all 120 people have left',
    comments: [said(1, 'Vikram R.', 'App owner', '2026-11-30', 'HR confirmed the list. Go ahead.')],
    changesRequest: null,
    rejection: null,
    tasks: 0,
  },
  {
    ref: 'APR-1037',
    title: 'Adobe to single-app plan',
    saving: 360_000,
    owner: 'Meera S.',
    ownerId: 'u_meera',
    stage: 'finance',
    status: 'open',
    whatChanges: '48 people move to a single-app plan',
    when: 'At renewal, 14 Dec 2026',
    affected: '48 people, told 7 days before',
    comments: [
      said(
        1,
        'Meera S.',
        'App owner',
        '2026-11-29',
        'These 48 only open one app. Fine to move them.',
      ),
    ],
    changesRequest: null,
    rejection: null,
    tasks: 0,
  },
  {
    ref: 'APR-1035',
    title: 'Review Salesforce renewal',
    saving: 160_000,
    owner: 'Priya N.',
    ownerId: 'u_priya',
    stage: 'finance',
    status: 'changes',
    whatChanges: 'Ask Salesforce to hold the price rise at 3%',
    when: 'Before 12 Jan 2027',
    affected: 'Nobody: price only',
    comments: [
      said(1, 'Priya N.', 'App owner', '2026-11-27', 'Quote attached. Worth pushing back.'),
    ],
    changesRequest: {
      by: 'Kavya L.',
      note: 'Please add the quote from Salesforce and what similar companies pay.',
    },
    rejection: null,
    tasks: 0,
  },
  {
    ref: 'APR-1031',
    title: 'Stop Miro Business',
    saving: 310_000,
    owner: 'Meera S.',
    ownerId: 'u_meera',
    stage: 'app-owner',
    status: 'open',
    whatChanges: 'Cancel Miro and use the Microsoft 365 whiteboard',
    when: 'At renewal, 20 Jan 2027',
    affected: '41 people, told 14 days before',
    comments: [],
    changesRequest: null,
    rejection: null,
    tasks: 0,
  },
  {
    ref: 'APR-1028',
    title: 'Reuse 6 Figma seats',
    saving: 90_000,
    owner: 'Meera S.',
    ownerId: 'u_meera',
    stage: 'done',
    status: 'approved',
    whatChanges: 'Give 6 idle Figma seats to Product',
    when: 'Done on 2 Dec 2026',
    affected: '6 people in Product',
    comments: [
      said(1, 'Meera S.', 'App owner', '2026-11-25', 'Product needs these now.'),
      said(2, 'Kavya L.', 'Finance', '2026-11-26', 'Approved.'),
      said(3, 'Priya N.', 'Procurement', '2026-11-27', 'Approved. Task created.'),
    ],
    changesRequest: null,
    rejection: null,
    tasks: 1,
  },
];

const stores = new Map<string, Stored[]>();
const audit: { at: string; by: string; action: string; ref: string }[] = [];
let nextNumber = 1043;
const storeFor = (companyId: string | null) => {
  const key = companyId ?? 'none';
  if (!stores.has(key)) stores.set(key, key === 'c_acme' ? seed() : []);
  return stores.get(key)!;
};
export const resetApprovals = () => {
  stores.clear();
  audit.length = 0;
  nextNumber = 1043;
};
/** Every decision, for Settings > Audit log once that page reads from here. */
export const auditEntries = () => [...audit];

const isYourStep = (a: Stored, v: Viewer): boolean => {
  if (a.status !== 'open') return false;
  if (a.stage === 'finance') return v.role === 'FINANCE';
  if (a.stage === 'procurement') return v.role === 'PROCUREMENT';
  if (a.stage === 'app-owner') return v.role === 'APP_OWNER' && a.ownerId === v.userId;
  return false;
};

const groupOf = (a: Stored, v: Viewer): ApprovalGroup =>
  a.status === 'rejected'
    ? 'closed'
    : a.status === 'changes'
      ? 'changes-requested'
      : isYourStep(a, v)
        ? 'waiting-on-you'
        : 'someone-else';

const statusLabel = (a: Stored, v: Viewer): string =>
  a.status === 'rejected'
    ? 'Rejected'
    : a.status === 'changes'
      ? 'Changes requested'
      : a.status === 'approved'
        ? 'Done · task created'
        : isYourStep(a, v)
          ? 'Waiting on you'
          : `Waiting on ${STAGE_LABEL[a.stage]}`;

const summary = (a: Stored, v: Viewer) => ({
  id: a.ref,
  ref: a.ref,
  title: a.title,
  saving: a.saving,
  group: groupOf(a, v),
  statusLabel: statusLabel(a, v),
});

const GROUP_ORDER: ApprovalGroup[] = [
  'waiting-on-you',
  'changes-requested',
  'someone-else',
  'closed',
];

export function listApprovals(
  companyId: string | null,
  v: Viewer,
  group: ApprovalGroup | null,
): ApprovalsResponse {
  const all = storeFor(companyId).map((a) => summary(a, v));
  const counts = Object.fromEntries(
    GROUP_ORDER.map((g) => [g, all.filter((x) => x.group === g).length]),
  ) as ApprovalsResponse['counts'];
  const items = all
    .filter((x) => !group || x.group === group)
    .sort(
      (x, y) => GROUP_ORDER.indexOf(x.group) - GROUP_ORDER.indexOf(y.group) || y.saving - x.saving,
    );
  return { items, counts };
}

const personAt = (a: Stored, stage: Stage): string | null =>
  stage === 'app-owner'
    ? a.owner
    : stage === 'finance' || stage === 'procurement'
      ? APPROVER[stage]
      : null;

function stepsOf(a: Stored, v: Viewer): ApprovalStep[] {
  const at = STAGES.indexOf(a.stage);
  const steps: ApprovalStep[] = [
    { key: 'suggested', label: 'Suggested', state: 'done', person: null, isYou: false },
  ];
  STAGES.forEach((key, i) => {
    const state: ApprovalStep['state'] =
      i < at || a.stage === 'done' ? 'done' : i === at ? 'current' : 'next';
    steps.push({
      key,
      label: STAGE_LABEL[key],
      state,
      person: state === 'current' ? personAt(a, key) : null,
      isYou: state === 'current' && isYourStep(a, v),
    });
  });
  return steps;
}

export function approvalDetail(
  companyId: string | null,
  v: Viewer,
  ref: string,
): ApprovalDetail | null {
  const a = storeFor(companyId).find((x) => x.ref === ref);
  if (!a) return null;
  const nextStage = STAGES[STAGES.indexOf(a.stage) + 1];
  return {
    ...summary(a, v),
    status: a.status,
    suggestedBy: 'SpendWise',
    suggestedFor: a.owner,
    steps: stepsOf(a, v),
    whatChanges: a.whatChanges,
    when: a.when,
    affected: a.affected,
    comments: a.comments,
    yourTurn: isYourStep(a, v),
    canResubmit:
      a.status === 'changes' &&
      (v.role === 'OWNER' ||
        v.role === 'ADMIN' ||
        (v.role === 'APP_OWNER' && a.ownerId === v.userId)),
    nextApprover:
      a.status === 'open' && nextStage && nextStage !== 'done'
        ? { name: personAt(a, nextStage) ?? '', role: STAGE_LABEL[nextStage] }
        : null,
    changesRequest: a.changesRequest,
    rejection: a.rejection,
  };
}

export type DecisionResult =
  Decision | { error: 'NOT_FOUND' | 'NOT_YOUR_STEP' | 'NOTE_REQUIRED' | 'WRONG_STATE' };

const say = (a: Stored, v: Viewer, action: ApprovalComment['action'], text: string) => {
  if (text)
    a.comments.push({
      id: `c${a.comments.length + 1}`,
      by: v.name,
      role: ROLE_LABEL[v.role],
      at: MOCK_TODAY,
      text,
      action,
    });
  audit.push({ at: MOCK_TODAY, by: v.name, action, ref: a.ref });
};

export function decide(
  companyId: string | null,
  v: Viewer,
  ref: string,
  action: 'approve' | 'request-changes' | 'reject' | 'resubmit',
  text: string,
): DecisionResult {
  const a = storeFor(companyId).find((x) => x.ref === ref);
  if (!a) return { error: 'NOT_FOUND' };
  const note = text.trim();
  let message = '';

  if (action === 'resubmit') {
    const detail = approvalDetail(companyId, v, ref);
    if (a.status !== 'changes') return { error: 'WRONG_STATE' };
    if (!detail?.canResubmit) return { error: 'NOT_YOUR_STEP' };
    a.status = 'open';
    a.changesRequest = null;
    say(a, v, 'resubmitted', note || 'Revised and sent again.');
    message = `Sent back to ${STAGE_LABEL[a.stage]}`;
  } else {
    if (a.status !== 'open') return { error: 'WRONG_STATE' };
    if (!isYourStep(a, v)) return { error: 'NOT_YOUR_STEP' };
    if (action !== 'approve' && !note) return { error: 'NOTE_REQUIRED' };
    if (action === 'approve') {
      const next = STAGES[STAGES.indexOf(a.stage) + 1] ?? 'done';
      a.stage = next;
      say(a, v, 'approved', note);
      if (next === 'done') {
        a.status = 'approved';
        a.tasks = 1;
        a.when = `Done on ${new Date(`${MOCK_TODAY}T00:00:00`).getDate()} Dec 2026`;
        message = 'Approved. An execution task was created';
      } else {
        message = `Approved. Sent to ${personAt(a, next) ?? ''} in ${STAGE_LABEL[next]}`;
      }
    } else if (action === 'request-changes') {
      a.status = 'changes';
      a.changesRequest = { by: v.name, note };
      say(a, v, 'requested-changes', note);
      message = `Sent back to ${a.owner} for changes`;
    } else {
      a.status = 'rejected';
      a.rejection = { by: v.name, reason: note };
      say(a, v, 'rejected', note);
      message = 'Rejected and closed';
    }
  }
  const approval = approvalDetail(companyId, v, ref);
  return approval ? { approval, message } : { error: 'NOT_FOUND' };
}

/** "Send for approval" on Savings ideas: each idea starts at its owner's step. */
/** Take back approvals nobody has decided yet (People's Undo). */
export function removeApprovals(companyId: string | null, refs: string[]) {
  const store = storeFor(companyId);
  for (let n = store.length - 1; n >= 0; n--) if (refs.includes(store[n]!.ref)) store.splice(n, 1);
}

export function createFromIdeas(companyId: string | null, ideas: Idea[]): string[] {
  const store = storeFor(companyId);
  return ideas.map((i) => {
    const ref = `APR-${nextNumber++}`;
    store.push({
      ref,
      title: i.title,
      saving: i.saving,
      owner: i.owner?.name ?? 'the owner',
      ownerId: i.owner?.id ?? null,
      stage: 'app-owner',
      status: 'open',
      whatChanges: i.title,
      when: 'After approval',
      affected: 'We work this out before anything changes',
      comments: [],
      changesRequest: null,
      rejection: null,
      tasks: 0,
    });
    return ref;
  });
}
