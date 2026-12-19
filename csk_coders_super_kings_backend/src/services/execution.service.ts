import { forbidden, notFound, unprocessable } from '../lib/errors';
import { plainError } from '../lib/executionConnectors';
import { formatInr } from '../lib/money';
import { notify } from '../lib/notify';
import { signFileToken } from '../lib/signedUrl';
import type { TenantDb } from '../lib/tenant';
import { Approval, ExecutionEvidence, ExecutionTask, Membership, Recommendation, User } from '../models';
import type { EvidenceKind } from '../models/ExecutionEvidence';
import type { Role } from '../models/Membership';
import type { TaskStatus } from '../models/ExecutionTask';
import type { ListTasksQuery } from '../validators/execution';
import { savingsStages } from './savings.service';

export interface Who {
  id: string;
  role: Role;
}

type TaskRow = ExecutionTask & {
  approval?: Approval | null;
  recommendation?: Recommendation | null;
  assignee?: User | null;
  doer?: User | null;
  evidence?: ExecutionEvidence[];
};

/** The chips on the screen. open = to do and in progress, waiting = waiting to verify. */
const GROUPS: Record<string, TaskStatus[]> = {
  open: ['TODO', 'IN_PROGRESS'],
  waiting: ['DONE'],
  realised: ['VERIFIED'],
  failed: ['FAILED'],
};

const ADMINS: Role[] = ['OWNER', 'ADMIN'];
const PROOF_ROLES: Role[] = ['OWNER', 'ADMIN', 'FINANCE', 'PROCUREMENT'];
/** Who may try a task again or give it to a person. The route checks this too; it is repeated here so no other caller can skip it. */
const ARRANGE_ROLES: Role[] = ['OWNER', 'ADMIN', 'PROCUREMENT'];

const taskCode = (n: number | null | undefined) => `EXE-${n ?? ''}`;
const approvalCode = (n: number | null | undefined) => `APR-${n ?? ''}`;

async function attachTaskRelations(db: TenantDb, tasks: ExecutionTask[], withEvidence = false): Promise<TaskRow[]> {
  if (tasks.length === 0) return [];
  const approvalIds = [...new Set(tasks.map((t) => t.approvalId).filter((x): x is string => !!x))];
  const recIds = [...new Set(tasks.map((t) => t.recommendationId).filter((x): x is string => !!x))];
  const userIds = [
    ...new Set(
      tasks.flatMap((t) => [t.assigneeId, t.doneBy]).filter((x): x is string => !!x),
    ),
  ];

  const [approvals, recs, users, evidenceList] = await Promise.all([
    approvalIds.length ? Approval.find(db.scope({ _id: { $in: approvalIds } })).select('number') : Promise.resolve([]),
    recIds.length ? Recommendation.find(db.scope({ _id: { $in: recIds } })).select('appId appLabel action') : Promise.resolve([]),
    userIds.length ? User.find({ _id: { $in: userIds } }).select('name') : Promise.resolve([]),
    withEvidence
      ? ExecutionEvidence.find(db.scope({ taskId: { $in: tasks.map((t) => t.id) } })).select('-data').sort({ createdAt: 1 })
      : Promise.resolve([]),
  ]);

  const approvalById = new Map(approvals.map((a) => [a.id, a]));
  const recById = new Map(recs.map((r) => [r.id, r]));
  const userById = new Map(users.map((u) => [u.id, u]));
  const evByTask = new Map<string, ExecutionEvidence[]>();
  for (const ev of evidenceList) {
    const list = evByTask.get(ev.taskId) ?? [];
    list.push(ev);
    evByTask.set(ev.taskId, list);
  }

  return tasks.map((t) => {
    const row = t as TaskRow;
    row.approval = t.approvalId ? (approvalById.get(t.approvalId) ?? null) : null;
    row.recommendation = t.recommendationId ? (recById.get(t.recommendationId) ?? null) : null;
    row.assignee = t.assigneeId ? (userById.get(t.assigneeId) ?? null) : null;
    row.doer = t.doneBy ? (userById.get(t.doneBy) ?? null) : null;
    if (withEvidence) row.evidence = evByTask.get(t.id) ?? [];
    return row;
  });
}

/** What the "Done by" column says under API / Manual. */
function doneByDetail(t: TaskRow): string {
  if (t.detail) return t.detail;
  if (t.mode === 'API') return `${t.connector ?? 'Vendor'} API`;
  return t.assignee?.name ?? 'Not given to anyone yet';
}

export function serializeTask(t: TaskRow) {
  return {
    id: t.id,
    number: t.number,
    code: taskCode(t.number),
    title: t.title,
    approval: t.approval ? { id: t.approval.id, number: t.approval.number, code: approvalCode(t.approval.number) } : null,
    recommendationId: t.recommendationId,
    mode: t.mode,
    connector: t.connector,
    doneBy: { mode: t.mode, detail: doneByDetail(t) },
    assignee: t.assignee ? { id: t.assignee.id, name: t.assignee.name } : null,
    status: t.status,
    amount: t.amount,
    amountFormatted: formatInr(t.amount),
    realisedAmount: t.realisedAmount,
    realisedAmountFormatted: t.realisedAmount === null ? null : formatInr(t.realisedAmount),
    createdAt: t.createdAt.toISOString(),
    doneAt: t.doneAt ? t.doneAt.toISOString() : null,
    verifiedAt: t.verifiedAt ? t.verifiedAt.toISOString() : null,
  };
}

/** The verb of the step where the change is made, in plain words. */
function actLabel(action: string | undefined, title: string): string {
  switch (action) {
    case 'REASSIGN': return 'Seats moved';
    case 'REDUCE_QUANTITY': return 'Seats removed';
    case 'CANCEL': return 'Subscription cancelled';
    case 'DOWNGRADE': return 'Plan changed';
    case 'CONSOLIDATE': return 'Tools merged';
    case 'REVIEW_RENEWAL': return 'Renewal handled';
    default:
      if (/^(give|reassign|move)\b/i.test(title)) return 'Seats moved';
      if (/^(remove|free|stop|cut|reduce|cancel)\b/i.test(title)) return 'Seats removed';
      return 'Change made';
  }
}

type StepState = 'done' | 'current' | 'failed' | 'todo';
export interface Step {
  key: 'created' | 'act' | 'verify';
  label: string;
  state: StepState;
  at: string | null;
  by: string | null;
  note: string | null;
}

/** The three steps of a task, worked out from where it stands. */
export function stepsOf(t: TaskRow): Step[] {
  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  const doer = t.doer?.name ?? (t.mode === 'API' ? `${t.connector ?? 'The vendor'} API` : t.assignee?.name ?? null);
  const label = actLabel(t.recommendation?.action, t.title);

  let act: Step;
  switch (t.status) {
    case 'DONE':
    case 'VERIFIED':
      act = { key: 'act', label, state: 'done', at: iso(t.doneAt), by: doer, note: null };
      break;
    case 'FAILED':
      act = { key: 'act', label, state: 'failed', at: null, by: null, note: plainError(t.errorCode, t.errorMessage) };
      break;
    case 'IN_PROGRESS':
      act = { key: 'act', label, state: 'current', at: iso(t.startedAt), by: doer, note: 'In progress' };
      break;
    default:
      act = {
        key: 'act', label, state: 'current', at: null, by: t.assignee?.name ?? null,
        note: t.mode === 'API' ? 'Waiting for the vendor API to run it' : 'Waiting for someone to start it',
      };
  }

  const verify: Step =
    t.status === 'VERIFIED'
      ? { key: 'verify', label: 'Verify', state: 'done', at: iso(t.verifiedAt), by: null, note: 'Checked and backed by proof' }
      : t.status === 'DONE'
        ? { key: 'verify', label: 'Verify', state: 'current', at: null, by: null, note: 'Waiting for checks and proof' }
        : { key: 'verify', label: 'Verify', state: 'todo', at: null, by: null, note: null };

  return [{ key: 'created', label: 'Task created', state: 'done', at: t.createdAt.toISOString(), by: null, note: null }, act, verify];
}

export const evidenceUrl = (id: string, merchantId: string) => {
  const { token, expiresAt } = signFileToken(`exe:${id}`, merchantId);
  return { url: `/api/execution-files/${token}`, expiresAt: expiresAt.toISOString() };
};

function serializeEvidence(e: ExecutionEvidence, merchantId: string) {
  return {
    id: e.id,
    kind: e.kind,
    fileName: e.fileName,
    mimeType: e.mimeType,
    sizeBytes: e.sizeBytes,
    amount: e.amount,
    amountFormatted: e.amount === null ? null : formatInr(e.amount),
    uploadedAt: e.createdAt.toISOString(),
    ...evidenceUrl(e.id, merchantId), // a link that works for 10 minutes
  };
}

/** Tasks per chip, for the whole company (they do not change with the filters). */
export async function taskCounts(db: TenantDb) {
  const [row] = await ExecutionTask.aggregate<{ all: number; open: number; waiting: number; realised: number; failed: number }>([
    { $match: { merchantId: db.merchantId } },
    {
      $group: {
        _id: null,
        all: { $sum: 1 },
        open: { $sum: { $cond: [{ $in: ['$status', ['TODO', 'IN_PROGRESS']] }, 1, 0] } },
        waiting: { $sum: { $cond: [{ $eq: ['$status', 'DONE'] }, 1, 0] } },
        realised: { $sum: { $cond: [{ $eq: ['$status', 'VERIFIED'] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $eq: ['$status', 'FAILED'] }, 1, 0] } },
      },
    },
    { $project: { _id: 0 } },
  ]);
  return row ?? { all: 0, open: 0, waiting: 0, realised: 0, failed: 0 };
}

export async function listTasks(db: TenantDb, who: Who, q: ListTasksQuery) {
  const filter: Record<string, unknown> = {};
  if (q.status) filter.status = { $in: GROUPS[q.status] ?? [q.status] };
  if (q.mode) filter.mode = q.mode;
  if (q.assignee) filter.assigneeId = q.assignee === 'me' ? who.id : q.assignee;
  if (q.cursor) filter.number = { $lt: Number(q.cursor) };

  const found = await ExecutionTask.find(db.scope(filter))
    .sort({ number: -1 })
    .limit(q.limit + 1);
  const hasMore = found.length > q.limit;
  const page = hasMore ? found.slice(0, q.limit) : found;
  const rows = await attachTaskRelations(db, page, false);
  const last = rows[rows.length - 1];
  return {
    items: rows.map(serializeTask),
    nextCursor: hasMore && last ? String(last.number) : null,
    counts: await taskCounts(db),
  };
}

async function findTask(db: TenantDb, id: string, withEvidence = false) {
  const task = await db.findById(ExecutionTask, id);
  if (!task) throw notFound('Task not found');
  const [row] = await attachTaskRelations(db, [task], withEvidence);
  return row;
}

export async function getTask(db: TenantDb, id: string) {
  const t = await findTask(db, id, true);
  const failed = t.status === 'FAILED';
  return {
    ...serializeTask(t),
    steps: stepsOf(t),
    checks: { vendorCountOk: t.vendorCountOk, inventoryOk: t.inventoryOk },
    error: failed ? { code: t.errorCode, message: plainError(t.errorCode, t.errorMessage) } : null,
    attempts: t.attempts,
    evidence: (t.evidence ?? []).map((e) => serializeEvidence(e, db.merchantId)),
    notice: failed ? 'Failed tasks never count towards savings.' : null,
  };
}

async function loadTaskOrThrow(db: TenantDb, id: string) {
  const task = await db.findById(ExecutionTask, id);
  if (!task) throw notFound('Task not found');
  return task;
}

const canWork = (who: Who, t: ExecutionTask) => ADMINS.includes(who.role) || t.assigneeId === who.id;
const NOT_YOURS = 'Only the person this task is given to, or an owner or admin, can do this';

const refuse = (t: ExecutionTask, action: string) =>
  unprocessable(`This task is ${t.status.toLowerCase().replace('_', ' ')}, so it cannot be ${action}`, 'INVALID_TRANSITION');

async function setStage(db: TenantDb, t: ExecutionTask, patch: Partial<Pick<Recommendation, 'status' | 'savingsStage'>>) {
  if (!t.recommendationId) return;
  await db.updateOne(Recommendation, { _id: t.recommendationId }, { $set: patch });
}

/** TODO -> IN_PROGRESS. The assignee, or an owner / admin (who then takes it if nobody had it). */
export async function startTask(db: TenantDb, who: Who, id: string) {
  const t = await loadTaskOrThrow(db, id);
  if (!canWork(who, t)) throw forbidden(NOT_YOURS);
  if (t.status !== 'TODO') throw refuse(t, 'started');
  const updated = await db.findOneAndUpdate(
    ExecutionTask,
    { _id: id, status: 'TODO' },
    { $set: { status: 'IN_PROGRESS', startedAt: new Date(), assigneeId: t.assigneeId ?? who.id } },
    { returnDocument: 'after' },
  );
  if (!updated) throw refuse(t, 'started');
  return { before: 'TODO' as const, task: await getTask(db, id) };
}

/** TODO / IN_PROGRESS -> DONE (waiting to verify). The change is made, but nothing counts as realised yet. */
export async function finishTask(db: TenantDb, who: Who, id: string) {
  const t = await loadTaskOrThrow(db, id);
  if (!canWork(who, t)) throw forbidden(NOT_YOURS);
  if (t.status !== 'TODO' && t.status !== 'IN_PROGRESS') throw refuse(t, 'marked done');
  const before = t.status;
  const updated = await db.findOneAndUpdate(
    ExecutionTask,
    { _id: id, status: { $in: ['TODO', 'IN_PROGRESS'] } },
    { $set: { status: 'DONE', doneAt: new Date(), doneBy: who.id, startedAt: t.startedAt ?? new Date(), errorCode: null, errorMessage: null } },
    { returnDocument: 'after' },
  );
  if (!updated) throw refuse(t, 'marked done');
  await setStage(db, t, { savingsStage: 'AVOIDED' });
  return { before, task: await getTask(db, id) };
}

/** FAILED -> TODO for a task the vendor API runs: the wait between tries starts again. */
export async function retryTask(db: TenantDb, who: Who, id: string) {
  if (!ARRANGE_ROLES.includes(who.role)) throw forbidden('Only an owner, admin or procurement can do this');
  const t = await loadTaskOrThrow(db, id);
  if (t.mode !== 'API') throw unprocessable('Only tasks the vendor API runs can be tried again', 'NOT_AN_API_TASK');
  if (t.status !== 'FAILED') throw refuse(t, 'tried again');
  const updated = await db.findOneAndUpdate(
    ExecutionTask,
    { _id: id, status: 'FAILED', mode: 'API' },
    { $set: { status: 'TODO', attempts: 0, nextAttemptAt: null, errorCode: null, errorMessage: null } },
    { returnDocument: 'after' },
  );
  if (!updated) throw refuse(t, 'tried again');
  return { before: 'FAILED' as const, task: await getTask(db, id) };
}

/** Hand the task to a person: manual from now on. Not for a change that is already made. */
export async function makeManual(db: TenantDb, who: Who, id: string, assigneeUserId: string) {
  if (!ARRANGE_ROLES.includes(who.role)) throw forbidden('Only an owner, admin or procurement can do this');
  const t = await loadTaskOrThrow(db, id);
  if (t.status === 'DONE' || t.status === 'VERIFIED') throw refuse(t, 'given to a person');
  const member = await Membership.findOne({ userId: assigneeUserId, merchantId: db.merchantId });
  if (!member) throw unprocessable('Choose someone who is a member of this company', 'NOT_A_MEMBER');

  const before = t.status;
  const updated = await db.findOneAndUpdate(
    ExecutionTask,
    { _id: id, status: { $nin: ['DONE', 'VERIFIED'] } },
    {
      $set: {
        mode: 'MANUAL',
        assigneeId: assigneeUserId,
        status: before === 'FAILED' ? 'TODO' : before,
        attempts: 0,
        nextAttemptAt: null,
        errorCode: null,
        errorMessage: null,
        detail: null,
      },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw refuse(t, 'given to a person');
  await notify([assigneeUserId], 'execution.assigned', `Task ${taskCode(t.number)} is yours`,
    `${t.title}. Make the change, then mark it done.`, '/execution');
  return { before, task: await getTask(db, id) };
}

export interface ProofInput {
  kind: EvidenceKind;
  amount?: number;
  file: { originalname: string; mimetype: string; size: number; buffer: Buffer };
}

/** Proof is attached while the task waits to be verified. */
export async function attachEvidence(db: TenantDb, who: Who, id: string, input: ProofInput) {
  const t = await loadTaskOrThrow(db, id);
  if (!(PROOF_ROLES.includes(who.role) || t.assigneeId === who.id)) throw forbidden(NOT_YOURS);
  if (t.status !== 'DONE') throw unprocessable('Proof can be attached once the change is made and the task waits to be verified', 'TASK_NOT_DONE');
  const evidence = await db.create(ExecutionEvidence, {
    taskId: t.id,
    kind: input.kind,
    fileName: input.file.originalname.slice(0, 200) || 'proof',
    mimeType: input.file.mimetype,
    sizeBytes: input.file.size,
    data: input.file.buffer,
    amount: input.amount ?? null,
    uploadedBy: who.id,
  });
  return { evidence: serializeEvidence(evidence, db.merchantId), kind: input.kind, task: await getTask(db, id) };
}

/**
 * DONE -> VERIFIED. Both checks must be ticked and proof must be attached. Only now does the saving
 * count as realised (the amount on the proof when it has one, else what the task was worth).
 */
export async function verifyTask(db: TenantDb, who: Who, id: string, checks: { vendorCountOk: boolean; inventoryOk: boolean }) {
  const t = await loadTaskOrThrow(db, id);
  if (t.status !== 'DONE') throw unprocessable('Only a task waiting to be verified can be verified', 'TASK_NOT_DONE');
  if (!checks.vendorCountOk || !checks.inventoryOk) {
    throw unprocessable('Tick both checks first: the vendor shows the new count, and the licence records match', 'CHECKS_NOT_CONFIRMED');
  }
  const proof = await ExecutionEvidence.find(db.scope({ taskId: t.id }))
    .select('amount createdAt')
    .sort({ createdAt: -1 });
  if (proof.length === 0) throw unprocessable('Attach an invoice, credit note or screenshot first', 'PROOF_REQUIRED');

  const realisedAmount = proof.find((p) => p.amount !== null)?.amount ?? t.amount;
  const updated = await db.findOneAndUpdate(
    ExecutionTask,
    { _id: id, status: 'DONE' },
    { $set: { status: 'VERIFIED', verifiedAt: new Date(), verifiedBy: who.id, vendorCountOk: true, inventoryOk: true, realisedAmount } },
    { returnDocument: 'after' },
  );
  if (!updated) throw unprocessable('Only a task waiting to be verified can be verified', 'TASK_NOT_DONE');
  await setStage(db, t, { status: 'DONE', savingsStage: 'REALISED' });

  const approval = await Approval.findOne(db.scope({ _id: t.approvalId })).select('createdBy');
  if (approval?.createdBy && approval.createdBy !== who.id) {
    await notify([approval.createdBy], 'execution.realised', `${formatInr(realisedAmount)} a year is now realised`,
      `${t.title} was checked and backed by proof.`, '/execution');
  }
  const stages = await savingsStages(db);
  return { realisedAmount, task: await getTask(db, id), stages };
}

/** For the public, signed download link. */
export const readEvidence = (db: TenantDb, id: string) =>
  ExecutionEvidence.findOne(db.scope({ _id: id })).select('+data');

/** The people a task can be given to: everyone who belongs to this company. */
export async function assignableMembers(db: TenantDb) {
  const members = await Membership.find({ merchantId: db.merchantId });
  const users = members.length
    ? await User.find({ _id: { $in: members.map((m) => m.userId) } }).select('name email')
    : [];
  const userById = new Map(users.map((u) => [u.id, u]));
  return {
    items: members
      .filter((m) => userById.has(m.userId))
      .map((m) => {
        const u = userById.get(m.userId)!;
        return { id: u.id, name: u.name, email: u.email, role: m.role };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}
