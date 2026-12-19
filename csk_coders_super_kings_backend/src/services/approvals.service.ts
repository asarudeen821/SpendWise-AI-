import { conflict, forbidden, notFound, unprocessable } from '../lib/errors';
import { connectorFor } from '../lib/executionConnectors';
import { formatInr } from '../lib/money';
import { paginate } from '../lib/pagination';
import type { TenantDb } from '../lib/tenant';
import { App, Approval, ApprovalChainStep, ApprovalEvent, ExecutionTask, Membership, Recommendation, User } from '../models';
import { APPROVAL_STEPS, type ApprovalStatus, type ApprovalStep } from '../models/Approval';
import type { ApprovalDecision } from '../models/ApprovalEvent';
import type { Role } from '../models/Membership';
import type { ApprovalGroup, ListApprovalsQuery } from '../validators/approvals';
import { DISMISS_DAYS } from './recommendations.service';

export type Step = ApprovalStep;
export interface Who {
  id: string;
  role: Role;
}

export { DISMISS_DAYS };
const DAY = 24 * 3600 * 1000;

const NO_OWNER_NOTE = 'No owner for this app, so this step passed by itself';

const STEP_LABEL: Record<Step | 'DONE', string> = {
  APP_OWNER: 'App owner',
  FINANCE: 'Finance',
  PROCUREMENT: 'Procurement',
  DONE: 'Done',
};

type RecRow = Recommendation & { app?: App | null };
type ApprovalRow = Approval & { recommendation?: RecRow | null; creator?: User | null; task?: ExecutionTask | null };

/** The person who has to decide the app-owner step: the owner named on the recommendation. */
const ownerIdOf = (a: ApprovalRow): string | null => a.recommendation?.ownerUserId ?? null;
export const refOf = (a: { number: number | null | undefined }) => `APR-${a.number ?? ''}`;

async function attachRecApps(db: TenantDb, recs: Recommendation[]): Promise<RecRow[]> {
  const appIds = [...new Set(recs.map((r) => r.appId).filter((x): x is string => !!x))];
  const apps = appIds.length ? await db.find(App, { _id: { $in: appIds } }) : [];
  const appById = new Map(apps.map((a) => [a.id, a]));
  return recs.map((r) => {
    const out = r as RecRow;
    out.app = r.appId ? (appById.get(r.appId) ?? null) : null;
    return out;
  });
}

async function attachApprovalRelations(db: TenantDb, approvals: Approval[], full = false): Promise<ApprovalRow[]> {
  if (approvals.length === 0) return [];
  const recIds = [...new Set(approvals.map((a) => a.recommendationId).filter((x): x is string => !!x))];
  const recsRaw = recIds.length ? await db.find(Recommendation, { _id: { $in: recIds } }) : [];
  const recs = await attachRecApps(db, recsRaw);
  const recById = new Map(recs.map((r) => [r.id, r]));

  let userById = new Map<string, User>();
  let taskByApprovalId = new Map<string, ExecutionTask>();
  if (full) {
    const creatorIds = [...new Set(approvals.map((a) => a.createdBy).filter((x): x is string => !!x))];
    const approvalIds = approvals.map((a) => a.id);
    const [users, tasks] = await Promise.all([
      creatorIds.length ? User.find({ _id: { $in: creatorIds } }) : Promise.resolve([]),
      db.find(ExecutionTask, { approvalId: { $in: approvalIds } }),
    ]);
    userById = new Map(users.map((u) => [u.id, u]));
    taskByApprovalId = new Map(tasks.map((t) => [t.approvalId, t]));
  }

  return approvals.map((a) => {
    const row = a as ApprovalRow;
    row.recommendation = a.recommendationId ? (recById.get(a.recommendationId) ?? null) : null;
    if (full) {
      row.creator = a.createdBy ? (userById.get(a.createdBy) ?? null) : null;
      row.task = taskByApprovalId.get(a.id) ?? null;
    }
    return row;
  });
}

// ---------------------------------------------------------------- the chain

/** The steps this company has switched on, in order (Settings > Approval chain). */
export async function enabledSteps(db: TenantDb): Promise<Step[]> {
  const off = await db.find(ApprovalChainStep, { enabled: false });
  const skipped = new Set(off.map((r) => r.step));
  return APPROVAL_STEPS.filter((s) => !skipped.has(s));
}

/**
 * The next step that has to be decided by a person. A switched-off step is skipped quietly; the
 * app-owner step passes by itself when the app has no owner. `passed` lists those auto-passed steps.
 */
export function nextStepAfter(chain: Step[], after: Step | null, hasOwner: boolean): { step: Step | 'DONE'; passed: Step[] } {
  const passed: Step[] = [];
  for (const s of APPROVAL_STEPS.slice(after ? APPROVAL_STEPS.indexOf(after) + 1 : 0)) {
    if (!chain.includes(s)) continue;
    if (s === 'APP_OWNER' && !hasOwner) {
      passed.push(s);
      continue;
    }
    return { step: s, passed };
  }
  return { step: 'DONE', passed };
}

/** Is it this person's turn? App owner step: the person must own the app. */
export function isYourTurn(a: { status: ApprovalStatus; currentStep: Step | 'DONE' }, ownerId: string | null, who: Who): boolean {
  if (a.status !== 'IN_APPROVAL') return false;
  if (a.currentStep === 'APP_OWNER') return who.role === 'APP_OWNER' && ownerId !== null && ownerId === who.id;
  return (a.currentStep === 'FINANCE' && who.role === 'FINANCE') || (a.currentStep === 'PROCUREMENT' && who.role === 'PROCUREMENT');
}

// ---------------------------------------------------------------- groups and lists

const NO_ROWS: Record<string, unknown> = { _id: { $in: [] } };

/** The approvals waiting on this person, as a MongoDB filter. null: nobody with this role has a turn. */
async function mineWhere(db: TenantDb, who: Who): Promise<Record<string, unknown> | null> {
  if (who.role === 'FINANCE' || who.role === 'PROCUREMENT') return { status: 'IN_APPROVAL', currentStep: who.role };
  if (who.role === 'APP_OWNER') {
    const ownedRecs = await Recommendation.find(db.scope({ ownerUserId: who.id })).select('_id');
    return {
      status: 'IN_APPROVAL',
      currentStep: 'APP_OWNER',
      recommendationId: { $in: ownedRecs.map((r) => r.id) },
    };
  }
  return null;
}

/**
 * Groups: mine (your turn), changes (sent back), others (waiting on someone else, or approved
 * and now a task), closed (rejected).
 */
function groupWhere(group: ApprovalGroup, mine: Record<string, unknown> | null): Record<string, unknown> {
  switch (group) {
    case 'mine':
      return mine ?? NO_ROWS;
    case 'changes':
      return { status: 'CHANGES_REQUESTED' };
    case 'closed':
      return { status: 'REJECTED' };
    case 'others':
      return mine
        ? { $or: [{ status: 'APPROVED' }, { status: 'IN_APPROVAL', $nor: [mine] }] }
        : { status: { $in: ['APPROVED', 'IN_APPROVAL'] } };
  }
}

function groupOf(a: ApprovalRow, who: Who): ApprovalGroup {
  if (a.status === 'REJECTED') return 'closed';
  if (a.status === 'CHANGES_REQUESTED') return 'changes';
  return isYourTurn(a, ownerIdOf(a), who) ? 'mine' : 'others';
}

function statusLabel(a: ApprovalRow, who: Who): string {
  if (a.status === 'REJECTED') return 'Rejected';
  if (a.status === 'CHANGES_REQUESTED') return 'Changes requested';
  if (a.status === 'APPROVED') return 'Done · task created';
  return isYourTurn(a, ownerIdOf(a), who) ? 'Waiting on you' : `Waiting on ${STEP_LABEL[a.currentStep as Step | 'DONE']}`;
}

export function serializeApproval(a: ApprovalRow, who: Who) {
  const app = a.recommendation?.app;
  const label = a.recommendation?.appLabel;
  return {
    id: a.id,
    ref: refOf(a),
    title: a.title,
    amount: a.amount,
    amountFormatted: formatInr(a.amount),
    status: a.status,
    statusLabel: statusLabel(a, who),
    group: groupOf(a, who),
    currentStep: a.currentStep,
    version: a.version,
    app: app ? { id: app.id, name: app.name } : label ? { id: null, name: label } : null,
    createdAt: a.createdAt.toISOString(),
  };
}

export async function listApprovals(db: TenantDb, who: Who, q: ListApprovalsQuery) {
  const groups = ['mine', 'changes', 'others', 'closed'] as const;
  const mine = await mineWhere(db, who);
  const [page, ...counts] = await Promise.all([
    paginate(Approval, {
      where: db.scope(q.group ? groupWhere(q.group, mine) : {}),
      limit: q.limit,
      cursor: q.cursor,
    }),
    ...groups.map((g) => db.count(Approval, groupWhere(g, mine))),
  ]);
  const rows = await attachApprovalRelations(db, page.rows, false);
  return {
    items: rows.map((r) => serializeApproval(r, who)),
    nextCursor: page.nextCursor,
    counts: Object.fromEntries(groups.map((g, i) => [g, counts[i]])) as Record<ApprovalGroup, number>,
  };
}

// ---------------------------------------------------------------- one approval

async function load(db: TenantDb, id: string): Promise<ApprovalRow> {
  const a = await db.findById(Approval, id);
  if (!a) throw notFound('Approval not found');
  const [row] = await attachApprovalRelations(db, [a], true);
  return row;
}

type EventRow = ApprovalEvent & { actor?: User | null };
async function eventsOf(db: TenantDb, approvalId: string): Promise<EventRow[]> {
  const events = await ApprovalEvent.find(db.scope({ approvalId })).sort({ createdAt: 1, _id: 1 });
  const actorIds = [...new Set(events.map((e) => e.actorUserId).filter((x): x is string => !!x))];
  const actors = actorIds.length ? await User.find({ _id: { $in: actorIds } }) : [];
  const actorById = new Map(actors.map((u) => [u.id, u]));
  return events.map((e) => {
    const row = e as EventRow;
    row.actor = e.actorUserId ? (actorById.get(e.actorUserId) ?? null) : null;
    return row;
  });
}

const person = (u: { id: string; name: string } | null | undefined) => (u ? { id: u.id, name: u.name } : null);

/** What the idea does, when, and who it touches. Worked out from the recommendation and its app. */
function describe(r: RecRow | null | undefined) {
  const name = r?.app?.name ?? r?.appLabel ?? 'the app';
  const affected: Record<string, string> = {
    REASSIGN: `Seats on ${name} move to people who need them`,
    DOWNGRADE: `People on ${name} move to a cheaper plan`,
    CONSOLIDATE: `People who use ${name} move to the tool you keep`,
    CANCEL: `${name} stops, or the seats are removed`,
    REDUCE_QUANTITY: `Seats nobody uses on ${name} are not renewed`,
    REVIEW_RENEWAL: 'Nobody: price and terms only',
  };
  return {
    whatChanges: r?.title ?? '',
    when: r?.app?.renewalDate ? `At renewal, ${r.app.renewalDate}` : 'After approval',
    affected: r ? (affected[r.action] ?? '') : '',
  };
}

export async function getApproval(db: TenantDb, id: string, who: Who) {
  const a = await load(db, id);
  const events = await eventsOf(db, id);
  const ownerId = ownerIdOf(a);
  const chain = await enabledSteps(db);
  const owner = ownerId ? await User.findById(ownerId).select('name') : null;

  const at = a.currentStep === 'DONE' ? APPROVAL_STEPS.length : APPROVAL_STEPS.indexOf(a.currentStep);
  const decided = (s: Step) =>
    [...events].reverse().find((e) => e.step === s && e.decision === 'APPROVE' && e.version === a.version);
  const stepRow = (s: Step) => {
    const i = APPROVAL_STEPS.indexOf(s);
    const state = a.status === 'APPROVED' || i < at ? 'done' : i === at ? 'current' : 'next';
    const e = decided(s);
    return {
      step: s,
      label: STEP_LABEL[s],
      state,
      /** A switched-off step still shows, marked skipped. */
      skipped: !chain.includes(s),
      /** Who has to act (app owner) or who did. Finance and Procurement are a whole role. */
      person: person(e?.actor) ?? (s === 'APP_OWNER' ? person(owner) : null),
      at: e ? e.createdAt.toISOString() : null,
    };
  };

  const lastOf = (d: ApprovalDecision) => [...events].reverse().find((e) => e.decision === d);
  const askedForChanges = a.status === 'CHANGES_REQUESTED' ? lastOf('REQUEST_CHANGES') : undefined;
  const rejected = a.status === 'REJECTED' ? lastOf('REJECT') : undefined;
  const next = a.status === 'IN_APPROVAL' && a.currentStep !== 'DONE' ? nextStepAfter(chain, a.currentStep, ownerId !== null).step : null;

  return {
    ...serializeApproval(a, who),
    suggestedBy: 'SpendWise',
    suggestedFor: person(owner),
    createdBy: person(a.creator),
    steps: [
      { step: 'SUGGESTED', label: 'Suggested', state: 'done', skipped: false, person: null, at: a.createdAt.toISOString() },
      ...APPROVAL_STEPS.map(stepRow),
      { step: 'DONE', label: 'Done', state: a.status === 'APPROVED' ? 'done' : 'next', skipped: false, person: null, at: a.status === 'APPROVED' ? a.updatedAt.toISOString() : null },
    ],
    ...describe(a.recommendation),
    comments: events.map((e) => ({
      id: e.id,
      step: e.step,
      decision: e.decision,
      note: e.note,
      version: e.version,
      actor: person(e.actor),
      at: e.createdAt.toISOString(),
    })),
    yourTurn: isYourTurn(a, ownerId, who),
    canResubmit: a.status === 'CHANGES_REQUESTED' && canResubmit(a, ownerId, who),
    nextApprover: next && next !== 'DONE' ? { role: next, label: STEP_LABEL[next] } : null,
    changesRequest: askedForChanges ? { by: person(askedForChanges.actor), note: askedForChanges.note, at: askedForChanges.createdAt.toISOString() } : null,
    rejection: rejected ? { by: person(rejected.actor), reason: rejected.note, at: rejected.createdAt.toISOString() } : null,
    task: a.task ? { id: a.task.id, status: a.task.status } : null,
  };
}

// ---------------------------------------------------------------- sending ideas for approval

export interface Outcome {
  approval: ApprovalRow;
  /** Who should hear about it, never the person who acted. */
  recipients: string[];
  summary: string;
  meta: Record<string, unknown>;
}

async function roleMembers(db: TenantDb, role: Role): Promise<string[]> {
  return (await Membership.find({ merchantId: db.merchantId, role }).select('userId')).map((m) => m.userId);
}

/** The people who have to act next on an approval sitting on `step`. */
async function recipientsForStep(db: TenantDb, step: Step | 'DONE', ownerId: string | null, createdBy: string | null): Promise<string[]> {
  if (step === 'DONE') return [createdBy, ownerId].filter((x): x is string => x !== null);
  if (step === 'APP_OWNER') return ownerId ? [ownerId] : [];
  return roleMembers(db, step);
}

async function addEvent(db: TenantDb, a: Approval, step: Step, decision: ApprovalDecision, actorUserId: string | null, note: string | null, version = a.version) {
  await db.create(ApprovalEvent, { approvalId: a.id, step, decision, actorUserId, note, version });
}

/** An approved idea becomes an approved recommendation and exactly one execution task. */
async function complete(db: TenantDb, a: ApprovalRow) {
  if (a.recommendationId) {
    await db.updateOne(
      Recommendation,
      { _id: a.recommendationId, status: 'IN_APPROVAL' },
      { $set: { status: 'APPROVED', savingsStage: 'APPROVED' } },
    );
  }
  // A vendor we have an API for makes the change itself; anything else is done by a person
  const connector = connectorFor(a.recommendation?.appLabel ?? a.recommendation?.app?.name ?? a.title);
  const existing = await db.findOne(ExecutionTask, { approvalId: a.id });
  if (!existing) {
    try {
      await db.create(ExecutionTask, {
        approvalId: a.id,
        recommendationId: a.recommendationId,
        title: a.title,
        amount: a.amount,
        ...(connector ? { mode: 'API', connector: connector.name } : {}),
      });
    } catch (e: unknown) {
      if ((e as { code?: number })?.code !== 11000) throw e;
    }
  }
}

/** Moves an approval to the next step that needs a person, or finishes it. */
async function moveOn(db: TenantDb, a: ApprovalRow, from: Step | null, version = a.version) {
  const { step, passed } = nextStepAfter(await enabledSteps(db), from, ownerIdOf(a) !== null);
  for (const p of passed) await addEvent(db, a, p, 'APPROVE', null, NO_OWNER_NOTE, version);
  return step;
}

export async function createApprovals(db: TenantDb, who: Who, ids: string[]) {
  const wanted = [...new Set(ids)];
  const recsRaw = await db.find(Recommendation, { _id: { $in: wanted } });
  if (recsRaw.length !== wanted.length) throw notFound('Idea not found');
  const recs = await attachRecApps(db, recsRaw);

  const live = await db.count(Approval, { recommendationId: { $in: wanted }, status: { $in: ['IN_APPROVAL', 'CHANGES_REQUESTED', 'APPROVED'] } });
  if (live > 0) throw conflict('One of these ideas has already been sent for approval');
  for (const r of recs) {
    if (r.status !== 'OPEN') throw unprocessable(`"${r.title}" is already ${r.status.toLowerCase().replace('_', ' ')}`, 'IDEA_NOT_OPEN');
    if (who.role === 'APP_OWNER' && r.ownerUserId !== who.id) throw forbidden('You can only send ideas for apps you own');
  }
  const chain = await enabledSteps(db);
  if (chain.length === 0) throw unprocessable('Every approval step is switched off in Settings', 'APPROVAL_CHAIN_EMPTY');

  const outcomes: Outcome[] = [];
  for (const id of wanted) {
    const r = recs.find((x) => x.id === id)!;
    const ownerId = r.ownerUserId ?? null;
    const { step: first, passed } = nextStepAfter(chain, null, ownerId !== null);
    let created: Approval;
    try {
      created = await db.create(Approval, {
        recommendationId: r.id,
        title: r.title,
        amount: r.yearlySaving,
        createdBy: who.id,
        currentStep: first,
        currentStepRole: first === 'DONE' ? null : first,
      });
    } catch (e: unknown) {
      if ((e as { code?: number })?.code === 11000) throw conflict('One of these ideas has already been sent for approval');
      throw e;
    }
    await db.updateOne(Recommendation, { _id: r.id, status: 'OPEN' }, { $set: { status: 'IN_APPROVAL' } });
    const row = await load(db, created.id);
    for (const p of passed) await addEvent(db, row, p, 'APPROVE', null, NO_OWNER_NOTE);
    if (first === 'DONE') await complete(db, row);
    outcomes.push({
      approval: await load(db, created.id),
      recipients: await recipientsForStep(db, first, ownerId, who.id),
      summary: `Sent "${r.title}" for approval (${formatInr(r.yearlySaving)})`,
      meta: { recommendationId: r.id, step: first, amount: r.yearlySaving },
    });
  }
  return outcomes;
}

// ---------------------------------------------------------------- decisions

const canResubmit = (a: ApprovalRow, ownerId: string | null, who: Who) =>
  a.createdBy === who.id || ownerId === who.id || who.role === 'OWNER' || who.role === 'ADMIN';

export type Action = 'approve' | 'request-changes' | 'reject' | 'resubmit';
const FROM_STATE: Record<Action, ApprovalStatus> = {
  approve: 'IN_APPROVAL',
  'request-changes': 'IN_APPROVAL',
  reject: 'IN_APPROVAL',
  resubmit: 'CHANGES_REQUESTED',
};

/**
 * One decision. The state check is part of the atomic update (status, step and version), so two people
 * deciding at once cannot both win.
 */
export async function decide(db: TenantDb, id: string, who: Who, action: Action, text?: string): Promise<Outcome> {
  const a = await load(db, id);
  const ownerId = ownerIdOf(a);
  const refuse = () =>
    unprocessable(`This approval is ${a.status.toLowerCase().replace('_', ' ')}, so it can't be ${action.replace('-', ' ')}d`, 'INVALID_TRANSITION');
  if (a.status !== FROM_STATE[action]) throw refuse();

  if (action === 'resubmit') {
    if (!canResubmit(a, ownerId, who)) throw forbidden('Only the person who sent it, the app owner or an admin can resubmit', 'NOT_YOUR_STEP');
  } else if (!isYourTurn(a, ownerId, who)) {
    throw forbidden('It is not your step', 'NOT_YOUR_STEP');
  }
  if (a.currentStep === 'DONE') throw refuse();
  const step = a.currentStep;
  const note = text?.trim() ? text.trim() : null;
  const guard = { _id: id, status: FROM_STATE[action], currentStep: step, version: a.version };
  const write = async (patch: Record<string, unknown>) => {
    const changed = await db.findOneAndUpdate(Approval, guard, { $set: patch }, { returnDocument: 'after' });
    if (!changed) throw refuse();
  };
  const label = refOf(a);
  let summary = '';
  let recipients: string[] = [];
  let meta: Record<string, unknown> = { step, version: a.version, amount: a.amount, note };

  if (action === 'approve') {
    const to = await moveOn(db, a, step);
    await write({ currentStep: to, currentStepRole: to === 'DONE' ? null : to, ...(to === 'DONE' ? { status: 'APPROVED' as const } : {}) });
    await addEvent(db, a, step, 'APPROVE', who.id, note);
    if (to === 'DONE') await complete(db, a);
    recipients = await recipientsForStep(db, to, ownerId, a.createdBy);
    summary = to === 'DONE' ? `Approved ${label} "${a.title}" at the last step` : `Approved ${label} "${a.title}", now with ${STEP_LABEL[to]}`;
    meta = { ...meta, to };
  } else if (action === 'request-changes') {
    await write({ status: 'CHANGES_REQUESTED' });
    await addEvent(db, a, step, 'REQUEST_CHANGES', who.id, note);
    recipients = [ownerId, a.createdBy].filter((x): x is string => x !== null);
    summary = `Asked for changes on ${label} "${a.title}"`;
  } else if (action === 'reject') {
    await write({ status: 'REJECTED' });
    await addEvent(db, a, step, 'REJECT', who.id, note);
    if (a.recommendationId) {
      await db.updateOne(
        Recommendation,
        { _id: a.recommendationId, status: 'IN_APPROVAL' },
        { $set: { status: 'REJECTED', dismissedReason: note, dismissedUntil: new Date(Date.now() + DISMISS_DAYS * DAY) } },
      );
    }
    recipients = [ownerId, a.createdBy].filter((x): x is string => x !== null);
    summary = `Rejected ${label} "${a.title}"`;
    meta = { ...meta, dismissedDays: DISMISS_DAYS };
  } else {
    const version = a.version + 1;
    const to = await moveOn(db, a, null, version);
    await write({ status: to === 'DONE' ? 'APPROVED' : 'IN_APPROVAL', version, currentStep: to, currentStepRole: to === 'DONE' ? null : to });
    await addEvent(db, a, step, 'RESUBMIT', who.id, note, version);
    if (to === 'DONE') await complete(db, a);
    recipients = await recipientsForStep(db, to, ownerId, a.createdBy);
    summary = `Resubmitted ${label} "${a.title}" (round ${version})`;
    meta = { ...meta, version, to };
  }

  return { approval: await load(db, id), recipients: recipients.filter((r) => r !== who.id), summary, meta };
}
