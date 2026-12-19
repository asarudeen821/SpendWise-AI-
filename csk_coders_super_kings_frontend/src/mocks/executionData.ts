import { delay, http, HttpResponse } from 'msw';
import type {
  Assignee,
  EvidenceKind,
  ExecutionCounts,
  ExecutionTask,
  SavingsStages,
  StageValue,
  TaskDetail,
  TaskEvidence,
  TaskMode,
  TaskStatus,
  TaskStep,
} from '@/api/execution';
import { env } from '@/lib/env';
import { formatINR } from '@/lib/formatINR';

/*
 * The Execution design board for Acme: 7 approved changes worth ₹11.1 L, ₹5.7 L changed at the vendor
 * (waiting to verify + realised) and ₹4.8 L realised. Savings found: 24 ideas, ₹38.6 L.
 */

interface Row {
  id: string;
  number: number;
  approvalNumber: number;
  title: string;
  amount: number;
  status: TaskStatus;
  mode: TaskMode;
  connector: string | null;
  detail: string;
  assignee: { id: string; name: string } | null;
  doneBy: string | null;
  createdAt: string;
  doneAt: string | null;
  verifiedAt: string | null;
  realisedAmount: number | null;
  errorCode: string | null;
  evidence: TaskEvidence[];
}

const IDENTIFIED = { count: 24, amount: 3_860_000 };

const ASSIGNEES: Assignee[] = [
  { id: 'u-meera', name: 'Meera S.', email: 'meera@acme.example', role: 'APP_OWNER' },
  { id: 'u-priya', name: 'Priya N.', email: 'priya@acme.example', role: 'PROCUREMENT' },
  { id: 'u-kavya', name: 'Kavya L.', email: 'kavya@acme.example', role: 'FINANCE' },
  // The same id as the signed-in demo user, so 'Do it myself' finds them
  { id: 'u_dev', name: 'Dev V.', email: 'dev@consultant.app', role: 'ADMIN' },
];

const ZOOM_ERROR =
  'Zoom refused the change: these seats sit on a plan that is locked until the renewal date. Ask Zoom to unlock it, or give the task to a person.';

const PROOF_URL = `data:application/pdf;base64,${btoa(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF',
)}`;

const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 3600 * 1000).toISOString();
const today1040 = () => {
  const d = new Date();
  d.setHours(10, 40, 0, 0);
  return d.toISOString();
};

const proof = (row: { number: number }): TaskEvidence[] => [
  {
    id: `ev-${row.number}`,
    kind: 'CREDIT_NOTE',
    fileName: `credit-note-${row.number}.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: 1200,
    amount: null,
    uploadedAt: daysAgo(7),
    url: PROOF_URL,
  },
];

const BOARD = (): Row[] => [
  {
    id: 'exe-311',
    number: 311,
    approvalNumber: 1019,
    title: 'Remove 64 leaver seats (October batch)',
    amount: 300_000,
    status: 'IN_PROGRESS',
    mode: 'MIXED',
    connector: null,
    detail: 'Microsoft 365, Slack, Zoom by API · 3 apps by Dev V.',
    assignee: null,
    doneBy: null,
    createdAt: daysAgo(14),
    doneAt: null,
    verifiedAt: null,
    realisedAmount: null,
    errorCode: null,
    evidence: [],
  },
  {
    id: 'exe-308',
    number: 308,
    approvalNumber: 1028,
    title: 'Give 6 idle Figma seats to Product',
    amount: 90_000,
    status: 'DONE',
    mode: 'MANUAL',
    connector: null,
    detail: 'Meera S. in Figma admin',
    assignee: { id: 'u-meera', name: 'Meera S.' },
    doneBy: 'Meera S.',
    createdAt: daysAgo(15),
    doneAt: today1040(),
    verifiedAt: null,
    realisedAmount: null,
    errorCode: null,
    evidence: [],
  },
  {
    id: 'exe-305',
    number: 305,
    approvalNumber: 1024,
    title: 'Stop paying for 68 unassigned Zoom seats',
    amount: 110_000,
    status: 'FAILED',
    mode: 'API',
    connector: 'Zoom',
    detail: 'Zoom API',
    assignee: null,
    doneBy: null,
    createdAt: daysAgo(16),
    doneAt: null,
    verifiedAt: null,
    realisedAmount: null,
    errorCode: '3412',
    evidence: [],
  },
  {
    id: 'exe-302',
    number: 302,
    approvalNumber: 1033,
    title: 'Cut DocuSign to 35 seats at renewal',
    amount: 130_000,
    status: 'TODO',
    mode: 'MANUAL',
    connector: null,
    detail: 'Priya N. with the DocuSign account manager',
    assignee: { id: 'u-priya', name: 'Priya N.' },
    doneBy: null,
    createdAt: daysAgo(17),
    doneAt: null,
    verifiedAt: null,
    realisedAmount: null,
    errorCode: null,
    evidence: [],
  },
  {
    id: 'exe-298',
    number: 298,
    approvalNumber: 1012,
    title: 'Remove 41 unused Microsoft 365 E3 seats',
    amount: 240_000,
    status: 'VERIFIED',
    mode: 'API',
    connector: 'Microsoft 365',
    detail: 'Microsoft 365 API',
    assignee: null,
    doneBy: 'Microsoft 365 API',
    createdAt: daysAgo(30),
    doneAt: daysAgo(20),
    verifiedAt: daysAgo(18),
    realisedAmount: 240_000,
    errorCode: null,
    evidence: proof({ number: 298 }),
  },
  {
    id: 'exe-296',
    number: 296,
    approvalNumber: 1009,
    title: 'Reassign 9 rarely used Salesforce seats',
    amount: 190_000,
    status: 'VERIFIED',
    mode: 'API',
    connector: 'Salesforce',
    detail: 'Salesforce API',
    assignee: null,
    doneBy: 'Salesforce API',
    createdAt: daysAgo(31),
    doneAt: daysAgo(21),
    verifiedAt: daysAgo(19),
    realisedAmount: 190_000,
    errorCode: null,
    evidence: proof({ number: 296 }),
  },
  {
    id: 'exe-291',
    number: 291,
    approvalNumber: 1010,
    title: 'Free 14 Jira seats from people who moved team',
    amount: 50_000,
    status: 'VERIFIED',
    mode: 'API',
    connector: 'Jira',
    detail: 'Jira API',
    assignee: null,
    doneBy: 'Jira API',
    createdAt: daysAgo(33),
    doneAt: daysAgo(22),
    verifiedAt: daysAgo(20),
    realisedAmount: 50_000,
    errorCode: null,
    evidence: proof({ number: 291 }),
  },
];

let rows = BOARD();

export function resetExecutionMock() {
  rows = BOARD();
}

const GROUPS: Record<string, TaskStatus[]> = {
  open: ['TODO', 'IN_PROGRESS'],
  waiting: ['DONE'],
  realised: ['VERIFIED'],
  failed: ['FAILED'],
};

const toTask = (r: Row): ExecutionTask => ({
  id: r.id,
  code: `EXE-${r.number}`,
  number: r.number,
  title: r.title,
  approval: {
    id: `apr-${r.approvalNumber}`,
    number: r.approvalNumber,
    code: `APR-${r.approvalNumber}`,
  },
  mode: r.mode,
  connector: r.connector,
  doneBy: { mode: r.mode, detail: r.detail },
  assignee: r.assignee,
  status: r.status,
  amount: r.amount,
  amountFormatted: formatINR(r.amount),
  realisedAmount: r.realisedAmount,
  realisedAmountFormatted: r.realisedAmount === null ? null : formatINR(r.realisedAmount),
  createdAt: r.createdAt,
  doneAt: r.doneAt,
  verifiedAt: r.verifiedAt,
});

const actLabel = (title: string) =>
  /^(give|reassign|move)\b/i.test(title)
    ? 'Seats moved'
    : /^(remove|free|stop|cut|reduce|cancel)\b/i.test(title)
      ? 'Seats removed'
      : 'Change made';

function stepsOf(r: Row): TaskStep[] {
  const label = actLabel(r.title);
  const act: TaskStep =
    r.status === 'DONE' || r.status === 'VERIFIED'
      ? { key: 'act', label, state: 'done', at: r.doneAt, by: r.doneBy, note: null }
      : r.status === 'FAILED'
        ? { key: 'act', label, state: 'failed', at: null, by: null, note: ZOOM_ERROR }
        : {
            key: 'act',
            label,
            state: 'current',
            at: null,
            by: r.assignee?.name ?? null,
            note: r.status === 'IN_PROGRESS' ? 'In progress' : 'Waiting for someone to start it',
          };
  const verify: TaskStep =
    r.status === 'VERIFIED'
      ? {
          key: 'verify',
          label: 'Verify',
          state: 'done',
          at: r.verifiedAt,
          by: null,
          note: 'Checked and backed by proof',
        }
      : r.status === 'DONE'
        ? {
            key: 'verify',
            label: 'Verify',
            state: 'current',
            at: null,
            by: null,
            note: 'Waiting for checks and proof',
          }
        : { key: 'verify', label: 'Verify', state: 'todo', at: null, by: null, note: null };
  return [
    { key: 'created', label: 'Task created', state: 'done', at: r.createdAt, by: null, note: null },
    act,
    verify,
  ];
}

const toDetail = (r: Row): TaskDetail => ({
  ...toTask(r),
  steps: stepsOf(r),
  checks: {
    vendorCountOk: r.status === 'VERIFIED' ? true : null,
    inventoryOk: r.status === 'VERIFIED' ? true : null,
  },
  error: r.status === 'FAILED' ? { code: r.errorCode, message: ZOOM_ERROR } : null,
  attempts: r.status === 'FAILED' ? 1 : 0,
  evidence: r.evidence,
  notice: r.status === 'FAILED' ? 'Failed tasks never count towards savings.' : null,
});

const counts = (): ExecutionCounts => ({
  all: rows.length,
  open: rows.filter((r) => GROUPS.open.includes(r.status)).length,
  waiting: rows.filter((r) => r.status === 'DONE').length,
  realised: rows.filter((r) => r.status === 'VERIFIED').length,
  failed: rows.filter((r) => r.status === 'FAILED').length,
});

const stage = (count: number, amount: number): StageValue => ({
  count,
  amount,
  amountFormatted: formatINR(amount),
});
const sum = (list: Row[], pick: (r: Row) => number) => list.reduce((s, r) => s + pick(r), 0);

export function stagesNow(): SavingsStages {
  const made = rows.filter((r) => r.status === 'DONE' || r.status === 'VERIFIED');
  const realised = rows.filter((r) => r.status === 'VERIFIED');
  return {
    identified: stage(IDENTIFIED.count, IDENTIFIED.amount),
    approved: stage(
      rows.length,
      sum(rows, (r) => r.amount),
    ),
    avoided: stage(
      made.length,
      sum(made, (r) => r.amount),
    ),
    realised: stage(
      realised.length,
      sum(realised, (r) => r.realisedAmount ?? r.amount),
    ),
  };
}

const apiError = (status: number, code: string, message: string, fields?: Record<string, string>) =>
  HttpResponse.json({ error: { code, message, fields } }, { status });

const find = (id: unknown) => rows.find((r) => r.id === String(id));
const refuse = (r: Row, action: string) =>
  apiError(
    422,
    'INVALID_TRANSITION',
    `This task is ${r.status.toLowerCase().replace('_', ' ')}, so it cannot be ${action}`,
  );
const lag = (ms = 300) => delay(env.isTest ? 0 : ms);

export const executionHandlers = [
  http.get('/api/execution/tasks', async ({ request }) => {
    await lag();
    const status = new URL(request.url).searchParams.get('status');
    const list = status
      ? rows.filter((r) => (GROUPS[status] ?? [status.toUpperCase()]).includes(r.status))
      : rows;
    return HttpResponse.json({
      items: [...list].sort((a, b) => b.number - a.number).map(toTask),
      nextCursor: null,
      counts: counts(),
    });
  }),

  http.get('/api/execution/assignees', async () => {
    await lag(150);
    return HttpResponse.json({ items: ASSIGNEES });
  }),

  http.get('/api/execution/tasks/:id', async ({ params }) => {
    await lag(200);
    const r = find(params.id);
    return r ? HttpResponse.json(toDetail(r)) : apiError(404, 'NOT_FOUND', 'Task not found');
  }),

  http.get('/api/savings/stages', async () => {
    await lag();
    return HttpResponse.json(stagesNow());
  }),

  http.post('/api/execution/tasks/:id/start', async ({ params }) => {
    await lag();
    const r = find(params.id);
    if (!r) return apiError(404, 'NOT_FOUND', 'Task not found');
    if (r.status !== 'TODO') return refuse(r, 'started');
    r.status = 'IN_PROGRESS';
    return HttpResponse.json(toDetail(r));
  }),

  http.post('/api/execution/tasks/:id/done', async ({ params }) => {
    await lag();
    const r = find(params.id);
    if (!r) return apiError(404, 'NOT_FOUND', 'Task not found');
    if (r.status !== 'TODO' && r.status !== 'IN_PROGRESS') return refuse(r, 'marked done');
    r.status = 'DONE';
    r.doneAt = new Date().toISOString();
    r.doneBy = r.assignee?.name ?? 'Dev V.';
    return HttpResponse.json(toDetail(r));
  }),

  http.post('/api/execution/tasks/:id/retry', async ({ params }) => {
    await lag();
    const r = find(params.id);
    if (!r) return apiError(404, 'NOT_FOUND', 'Task not found');
    if (r.mode !== 'API')
      return apiError(422, 'NOT_AN_API_TASK', 'Only tasks the vendor API runs can be tried again');
    if (r.status !== 'FAILED') return refuse(r, 'tried again');
    r.status = 'TODO';
    r.errorCode = null;
    return HttpResponse.json(toDetail(r));
  }),

  http.post('/api/execution/tasks/:id/make-manual', async ({ params, request }) => {
    await lag();
    const r = find(params.id);
    if (!r) return apiError(404, 'NOT_FOUND', 'Task not found');
    const { assigneeUserId } = (await request.json()) as { assigneeUserId: string };
    const person = ASSIGNEES.find((a) => a.id === assigneeUserId);
    if (!person)
      return apiError(422, 'NOT_A_MEMBER', 'Choose someone who is a member of this company');
    if (r.status === 'DONE' || r.status === 'VERIFIED') return refuse(r, 'given to a person');
    r.mode = 'MANUAL';
    r.assignee = { id: person.id, name: person.name };
    r.detail = person.name;
    r.errorCode = null;
    if (r.status === 'FAILED') r.status = 'TODO';
    return HttpResponse.json(toDetail(r));
  }),

  http.post('/api/execution/tasks/:id/evidence', async ({ params, request }) => {
    await lag();
    const r = find(params.id);
    if (!r) return apiError(404, 'NOT_FOUND', 'Task not found');
    if (r.status !== 'DONE')
      return apiError(
        422,
        'TASK_NOT_DONE',
        'Proof can be attached once the change is made and the task waits to be verified',
      );
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File))
      return apiError(400, 'VALIDATION_ERROR', 'Validation failed', {
        file: 'Attach the invoice, credit note or screenshot',
      });
    r.evidence.push({
      id: `ev-${r.number}-${r.evidence.length + 1}`,
      kind: String(form.get('kind')) as EvidenceKind,
      fileName: file.name,
      mimeType: file.type || 'application/pdf',
      sizeBytes: file.size,
      amount: null,
      uploadedAt: new Date().toISOString(),
      url: PROOF_URL,
    });
    return HttpResponse.json(toDetail(r), { status: 201 });
  }),

  http.post('/api/execution/tasks/:id/verify', async ({ params, request }) => {
    await lag(400);
    const r = find(params.id);
    if (!r) return apiError(404, 'NOT_FOUND', 'Task not found');
    const body = (await request.json()) as { vendorCountOk: boolean; inventoryOk: boolean };
    if (r.status !== 'DONE')
      return apiError(422, 'TASK_NOT_DONE', 'Only a task waiting to be verified can be verified');
    if (!body.vendorCountOk || !body.inventoryOk)
      return apiError(
        422,
        'CHECKS_NOT_CONFIRMED',
        'Tick both checks first: the vendor shows the new count, and the licence records match',
      );
    if (r.evidence.length === 0)
      return apiError(422, 'PROOF_REQUIRED', 'Attach an invoice, credit note or screenshot first');
    r.status = 'VERIFIED';
    r.verifiedAt = new Date().toISOString();
    r.realisedAmount = r.amount;
    const stages = stagesNow();
    return HttpResponse.json({
      task: toDetail(r),
      stages,
      realised: {
        amount: stages.realised.amount,
        amountFormatted: stages.realised.amountFormatted,
      },
      message: `${formatINR(r.amount)} a year now counts as realised. In total ${stages.realised.amountFormatted} is realised.`,
    });
  }),
];
