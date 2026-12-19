import { notFound, unprocessable } from '../lib/errors';
import { formatInr } from '../lib/money';
import { paginate } from '../lib/pagination';
import type { TenantDb } from '../lib/tenant';
import { App, Membership, Saving, User } from '../models';
import { SAVING_STATUSES } from '../models/Saving';
import type { ListSavingsQuery } from '../validators/savings';
import { taskStages } from './executionStages';

type SavingRow = Saving & { app?: App | null; decider?: User | null };

async function attachSavingRelations(db: TenantDb, rows: Saving[]): Promise<SavingRow[]> {
  if (rows.length === 0) return [];
  const appIds = [...new Set(rows.map((s) => s.appId).filter((x): x is string => !!x))];
  const deciderIds = [...new Set(rows.map((s) => s.decidedBy).filter((x): x is string => !!x))];
  const [apps, users] = await Promise.all([
    appIds.length ? db.find(App, { _id: { $in: appIds } }) : Promise.resolve([]),
    deciderIds.length ? User.find({ _id: { $in: deciderIds } }).select('name') : Promise.resolve([]),
  ]);
  const appById = new Map(apps.map((a) => [a.id, a]));
  const userById = new Map(users.map((u) => [u.id, u]));
  return rows.map((s) => {
    const out = s as SavingRow;
    out.app = s.appId ? (appById.get(s.appId) ?? null) : null;
    out.decider = s.decidedBy ? (userById.get(s.decidedBy) ?? null) : null;
    return out;
  });
}

export const serializeSaving = (s: SavingRow) => ({
  id: s.id,
  type: s.type,
  title: s.title,
  amount: s.amount,
  amountFormatted: formatInr(s.amount),
  status: s.status,
  app: s.app ? { id: s.app.id, name: s.app.name } : null,
  decidedBy: s.decider ? { id: s.decider.id, name: s.decider.name } : null,
  decidedAt: s.decidedAt ? s.decidedAt.toISOString() : null,
  decisionNote: s.decisionNote,
  createdAt: s.createdAt.toISOString(),
  updatedAt: s.updatedAt.toISOString(),
});

// Savings are produced by the optimiser; the API only reads them and records decisions.

export async function listSavings(db: TenantDb, q: ListSavingsQuery) {
  const where: Record<string, unknown> = {};
  if (q.status) where.status = q.status;
  if (q.type) where.type = q.type;
  if (q.appId) where.appId = q.appId;
  const { rows, nextCursor } = await paginate(Saving, {
    where: db.scope(where),
    limit: q.limit,
    cursor: q.cursor,
  });
  const hydrated = await attachSavingRelations(db, rows);
  return { items: hydrated.map((r) => serializeSaving(r)), nextCursor };
}

export async function getSaving(db: TenantDb, id: string) {
  const saving = await db.findById(Saving, id);
  if (!saving) throw notFound('Saving not found');
  const [hydrated] = await attachSavingRelations(db, [saving]);
  return hydrated;
}

/** Totals per status. "found" is everything the optimiser found that was not rejected. */
export async function savingsSummary(db: TenantDb) {
  const rows = await Saving.aggregate<{ _id: string; n: number; total: number }>([
    { $match: { merchantId: db.merchantId } },
    { $group: { _id: '$status', n: { $sum: 1 }, total: { $sum: '$amount' } } },
  ]);
  const byStatus = Object.fromEntries(
    SAVING_STATUSES.map((st) => {
      const r = rows.find((x) => x._id === st);
      const amount = r?.total ?? 0;
      return [st, { count: r?.n ?? 0, amount, amountFormatted: formatInr(amount) }];
    }),
  ) as Record<(typeof SAVING_STATUSES)[number], { count: number; amount: number; amountFormatted: string }>;
  const found = SAVING_STATUSES.filter((st) => st !== 'REJECTED').reduce((sum, st) => sum + byStatus[st].amount, 0);
  return { found, foundFormatted: formatInr(found), byStatus };
}

export interface Stage {
  count: number;
  amount: number;
  amountFormatted: string;
}

/**
 * The savings funnel, each stage a subset of the one before:
 * identified (found, not rejected) > approved (approved or done) > avoided (done, proof pending) / realised (done, proof attached).
 * Shared by GET /api/savings/stages and the dashboard so the two always agree.
 * Once a company has execution tasks, approved / avoided / realised come from the tasks (see executionStages.ts).
 */
export async function savingsStages(db: TenantDb) {
  const [r] = await Saving.aggregate<{
    identified_n: number;
    identified_amt: number;
    approved_n: number;
    approved_amt: number;
    avoided_n: number;
    avoided_amt: number;
    realised_n: number;
    realised_amt: number;
  }>([
    { $match: { merchantId: db.merchantId } },
    {
      $group: {
        _id: null,
        identified_n: { $sum: { $cond: [{ $ne: ['$status', 'REJECTED'] }, 1, 0] } },
        identified_amt: { $sum: { $cond: [{ $ne: ['$status', 'REJECTED'] }, '$amount', 0] } },
        approved_n: { $sum: { $cond: [{ $in: ['$status', ['APPROVED', 'IMPLEMENTED']] }, 1, 0] } },
        approved_amt: { $sum: { $cond: [{ $in: ['$status', ['APPROVED', 'IMPLEMENTED']] }, '$amount', 0] } },
        avoided_n: {
          $sum: {
            $cond: [
              { $and: [{ $eq: ['$status', 'IMPLEMENTED'] }, { $eq: [{ $ifNull: ['$proofAttachedAt', null] }, null] }] },
              1,
              0,
            ],
          },
        },
        avoided_amt: {
          $sum: {
            $cond: [
              { $and: [{ $eq: ['$status', 'IMPLEMENTED'] }, { $eq: [{ $ifNull: ['$proofAttachedAt', null] }, null] }] },
              '$amount',
              0,
            ],
          },
        },
        realised_n: {
          $sum: {
            $cond: [
              { $and: [{ $eq: ['$status', 'IMPLEMENTED'] }, { $ne: [{ $ifNull: ['$proofAttachedAt', null] }, null] }] },
              1,
              0,
            ],
          },
        },
        realised_amt: {
          $sum: {
            $cond: [
              { $and: [{ $eq: ['$status', 'IMPLEMENTED'] }, { $ne: [{ $ifNull: ['$proofAttachedAt', null] }, null] }] },
              '$amount',
              0,
            ],
          },
        },
      },
    },
  ]);

  const row = r ?? {
    identified_n: 0,
    identified_amt: 0,
    approved_n: 0,
    approved_amt: 0,
    avoided_n: 0,
    avoided_amt: 0,
    realised_n: 0,
    realised_amt: 0,
  };
  const stage = (count: number, amount: number): Stage => ({ count, amount, amountFormatted: formatInr(amount) });
  const legacy = {
    identified: stage(row.identified_n, row.identified_amt),
    approved: stage(row.approved_n, row.approved_amt),
    avoided: stage(row.avoided_n, row.avoided_amt),
    realised: stage(row.realised_n, row.realised_amt),
  };
  // Once a company has execution tasks, they decide the later stages (a verified task is what counts as realised)
  const tasks = await taskStages(db);
  return tasks ? { identified: legacy.identified, ...tasks } : legacy;
}

export type Decision = 'APPROVED' | 'REJECTED' | 'IMPLEMENTED';
const FROM: Record<Decision, 'OPEN' | 'APPROVED'> = { APPROVED: 'OPEN', REJECTED: 'OPEN', IMPLEMENTED: 'APPROVED' };

/**
 * OPEN -> APPROVED | REJECTED, APPROVED -> IMPLEMENTED. The status check is part of the atomic update,
 * so two people deciding at once cannot both win.
 */
export async function decide(db: TenantDb, id: string, to: Decision, actorId: string, note?: string) {
  const saving = await getSaving(db, id);
  const from = FROM[to];
  const refuse = () =>
    unprocessable(`This saving is ${saving.status}; only ${from} savings can be ${to.toLowerCase()}`, 'INVALID_TRANSITION');
  if (saving.status !== from) throw refuse();

  const patch = to === 'IMPLEMENTED'
    ? { status: to, ...(note ? { decisionNote: note } : {}) }
    : { status: to, decidedBy: actorId, decidedAt: new Date(), decisionNote: note ?? null };
  const changed = await db.findOneAndUpdate(Saving, { _id: id, status: from }, { $set: patch }, { returnDocument: 'after' });
  if (!changed) throw refuse();
  return { before: from, saving: await getSaving(db, id) };
}

/** Who should hear about a decision (never the person who made it). */
export async function decisionRecipients(db: TenantDb, saving: SavingRow, to: Decision, actorId: string) {
  const ids = new Set<string>();
  if (to !== 'IMPLEMENTED' && saving.appId) {
    const app = await db.findById(App, saving.appId);
    if (app?.ownerUserId) ids.add(app.ownerUserId);
  }
  if (to === 'APPROVED') {
    const buyers = await Membership.find({ merchantId: db.merchantId, role: 'PROCUREMENT' }).select('userId');
    buyers.forEach((m) => ids.add(m.userId));
  }
  if (to === 'IMPLEMENTED' && saving.decidedBy) ids.add(saving.decidedBy);
  ids.delete(actorId);
  return [...ids];
}
