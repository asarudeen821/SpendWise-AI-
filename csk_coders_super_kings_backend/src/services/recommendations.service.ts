import { forbidden, notFound, unprocessable, validation } from '../lib/errors';
import { formatInr } from '../lib/money';
import type { TenantDb } from '../lib/tenant';
import { App, Recommendation, User } from '../models';
import type { Role } from '../models/Membership';
import { RECOMMENDATION_ACTIONS, type RecommendationAction } from '../models/Recommendation';
import type { ListRecommendationsQuery } from '../validators/recommendations';

/** A dismissed or rejected idea is not suggested again for this long (unless the usage changes by more than 20%). */
export const DISMISS_DAYS = 90;
const DAY = 24 * 3600 * 1000;

export interface Who {
  id: string;
  role: Role;
}

type Row = Recommendation & { app?: App | null; owner?: User | null };

async function attachRelations(db: TenantDb, recs: Recommendation[]): Promise<Row[]> {
  if (recs.length === 0) return [];
  const appIds = [...new Set(recs.map((r) => r.appId).filter((x): x is string => !!x))];
  const ownerIds = [...new Set(recs.map((r) => r.ownerUserId).filter((x): x is string => !!x))];
  const [apps, owners] = await Promise.all([
    appIds.length ? db.find(App, { _id: { $in: appIds } }) : Promise.resolve([]),
    ownerIds.length ? User.find({ _id: { $in: ownerIds } }).select('name') : Promise.resolve([]),
  ]);
  const appById = new Map(apps.map((a) => [a.id, a]));
  const ownerById = new Map(owners.map((u) => [u.id, u]));
  return recs.map((r) => {
    const out = r as Row;
    out.app = r.appId ? (appById.get(r.appId) ?? null) : null;
    out.owner = r.ownerUserId ? (ownerById.get(r.ownerUserId) ?? null) : null;
    return out;
  });
}

export const serializeRecommendation = (r: Row) => ({
  id: r.id,
  subscriptionId: r.appId,
  app: r.app ? { id: r.app.id, name: r.app.name } : r.appLabel ? { id: null, name: r.appLabel } : null,
  rule: r.rule,
  action: r.action,
  title: r.title,
  reason: r.reason,
  evidence: r.evidence,
  confidence: r.confidence,
  yearlySaving: r.yearlySaving,
  yearlySavingFormatted: formatInr(r.yearlySaving),
  owner: r.owner ? { id: r.owner.id, name: r.owner.name } : null,
  status: r.status,
  savingsStage: r.savingsStage,
  dismissedUntil: r.dismissedUntil ? r.dismissedUntil.toISOString() : null,
  createdAt: r.createdAt.toISOString(),
});

// Biggest saving first. The cursor is the last row's [saving, id], so pages never repeat or skip a row.
const encode = (saving: number, id: string) => Buffer.from(JSON.stringify([saving, id])).toString('base64url');
function decode(cursor: string): { saving: number; id: string } {
  try {
    const [saving, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof saving !== 'number' || typeof id !== 'string') throw new Error();
    return { saving, id };
  } catch {
    throw validation({ cursor: 'Invalid cursor' });
  }
}

/**
 * Ideas of one status (open by default), biggest saving first, plus the tiles: count and money per action
 * and the total. The tiles never narrow with the type filter, so choosing a tile does not change the others.
 */
export async function listRecommendations(db: TenantDb, q: ListRecommendationsQuery) {
  const filter: Record<string, unknown> = { status: q.status };
  if (q.type) filter.action = q.type;
  if (q.cursor) {
    const c = decode(q.cursor);
    filter.$or = [{ yearlySaving: { $lt: c.saving } }, { yearlySaving: c.saving, _id: { $lt: c.id } }];
  }

  const [found, tiles] = await Promise.all([
    Recommendation.find(db.scope(filter))
      .sort({ yearlySaving: -1, _id: -1 })
      .limit(q.limit + 1),
    Recommendation.aggregate<{ _id: RecommendationAction; n: number; total: number }>([
      { $match: { merchantId: db.merchantId, status: q.status } },
      { $group: { _id: '$action', n: { $sum: 1 }, total: { $sum: '$yearlySaving' } } },
    ]),
  ]);

  const page = found.length > q.limit ? found.slice(0, q.limit) : found;
  const rows = await attachRelations(db, page);
  const last = rows[rows.length - 1];

  const summary = RECOMMENDATION_ACTIONS.map((action) => {
    const t = tiles.find((x) => x._id === action);
    const amount = t?.total ?? 0;
    return { action, count: t?.n ?? 0, amount, amountFormatted: formatInr(amount) };
  });
  const total = summary.reduce((s, t) => s + t.amount, 0);
  return {
    items: rows.map((r) => serializeRecommendation(r)),
    nextCursor: found.length > q.limit && last ? encode(last.yearlySaving, last.id) : null,
    summary,
    total: { count: summary.reduce((s, t) => s + t.count, 0), amount: total, amountFormatted: formatInr(total) },
  };
}

/** An app owner may act only on their own ideas. */
async function find(db: TenantDb, id: string, who?: Who): Promise<Row> {
  const rec = await db.findById(Recommendation, id);
  if (!rec) throw notFound('Idea not found');
  if (who?.role === 'APP_OWNER' && rec.ownerUserId !== who.id) throw forbidden('You can only change ideas for apps you own');
  const [row] = await attachRelations(db, [rec]);
  return row;
}

/** Set an idea aside for 90 days. The engine leaves it alone until then, unless usage moves by more than 20%. */
export async function dismiss(db: TenantDb, id: string, who: Who, reason?: string) {
  const r = await find(db, id, who);
  const refuse = () => unprocessable(`This idea is ${r.status.toLowerCase().replace('_', ' ')}; only open ideas can be set aside`, 'INVALID_TRANSITION');
  if (r.status !== 'OPEN') throw refuse();
  const changed = await db.findOneAndUpdate(
    Recommendation,
    { _id: id, status: 'OPEN' },
    { $set: { status: 'DISMISSED', dismissedUntil: new Date(Date.now() + DISMISS_DAYS * DAY), dismissedReason: reason?.trim() || null } },
    { returnDocument: 'after' },
  );
  if (!changed) throw refuse();
  return { before: r.status, recommendation: await find(db, id) };
}

/** Undo for "Not now": the idea comes back as open. */
export async function restore(db: TenantDb, id: string, who: Who) {
  const r = await find(db, id, who);
  const refuse = () => unprocessable('Only ideas that were set aside can be brought back', 'INVALID_TRANSITION');
  if (r.status !== 'DISMISSED') throw refuse();
  const changed = await db.findOneAndUpdate(
    Recommendation,
    { _id: id, status: 'DISMISSED' },
    { $set: { status: 'OPEN', dismissedUntil: null, dismissedReason: null } },
    { returnDocument: 'after' },
  );
  if (!changed) throw refuse();
  return { before: r.status, recommendation: await find(db, id) };
}
