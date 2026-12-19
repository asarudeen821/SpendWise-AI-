import crypto from 'crypto';
import type { Request } from 'express';
import { IMPERSONATION_TTL_SECONDS, signImpersonationToken } from '../lib/auth';
import { writeAudit } from '../lib/audit';
import { AppError, notFound, validation } from '../lib/errors';
import { formatInr } from '../lib/money';
import { notify } from '../lib/notify';
import { logPlatformQuery, withPlatform, type PlatformDb } from '../lib/platformDb';
import { withTenant } from '../lib/tenant';
import {
  App,
  AuditLog,
  ExecutionTask,
  Integration,
  Membership,
  Merchant,
  PlatformImpersonation,
  SpendRecord,
} from '../models';
import type { MerchantPlan } from '../models/Merchant';
import type { ListMerchantsQuery, MerchantStatus } from '../validators/platform';

const TRIAL_DAYS = 30;
const ACTIVE_WINDOW_DAYS = 7;

export interface MerchantItem {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  plan: MerchantPlan;
  users: number;
  apps: number;
  spendTracked: number;
  spendTrackedFormatted: string;
  lastActiveAt: string | null;
  status: MerchantStatus;
}

const statusOf = (m: { paused: boolean; plan: MerchantPlan; createdAt: Date }, now: Date): MerchantStatus => {
  if (m.paused) return 'PAUSED';
  if (m.plan === 'FREE' && m.createdAt.getTime() > now.getTime() - TRIAL_DAYS * 86_400_000) return 'TRIAL';
  return 'ACTIVE';
};

const encodeCursor = (sortName: string, id: string) => Buffer.from(JSON.stringify([sortName, id])).toString('base64url');
function decodeCursor(cursor: string): { sortName: string; id: string } {
  try {
    const [sortName, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof sortName !== 'string' || typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error();
    return { sortName, id };
  } catch {
    throw validation({ cursor: 'Invalid cursor' });
  }
}

const twelveMonthsAgoIso = (now = new Date()): string => {
  const d = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), now.getUTCDate()));
  return d.toISOString().slice(0, 10);
};

async function hydrateItems(db: PlatformDb, purpose: string, merchants: Merchant[], now = new Date()): Promise<MerchantItem[]> {
  if (merchants.length === 0) return [];
  const ids = merchants.map((m) => m.id);
  const since12m = twelveMonthsAgoIso(now);
  db.log(purpose, ids.length === 1 ? ids[0] : undefined);

  const [memberAgg, appAgg, spendAgg, auditAgg] = await Promise.all([
    Membership.aggregate<{ _id: string; n: number }>([
      { $match: { merchantId: { $in: ids } } },
      { $group: { _id: '$merchantId', n: { $sum: 1 } } },
    ]),
    App.aggregate<{ _id: string; n: number }>([
      { $match: { merchantId: { $in: ids }, status: { $ne: 'RETIRED' } } },
      { $group: { _id: '$merchantId', n: { $sum: 1 } } },
    ]),
    SpendRecord.aggregate<{ _id: string; total: number }>([
      { $match: { merchantId: { $in: ids }, periodStart: { $gte: since12m } } },
      { $group: { _id: '$merchantId', total: { $sum: '$amount' } } },
    ]),
    AuditLog.aggregate<{ _id: string; last: Date }>([
      { $match: { merchantId: { $in: ids }, action: { $not: /^platform\./ } } },
      { $group: { _id: '$merchantId', last: { $max: '$createdAt' } } },
    ]),
  ]);

  const usersByM = new Map(memberAgg.map((r) => [r._id, r.n]));
  const appsByM = new Map(appAgg.map((r) => [r._id, r.n]));
  const spendByM = new Map(spendAgg.map((r) => [r._id, r.total]));
  const activeByM = new Map(auditAgg.map((r) => [r._id, r.last]));

  return merchants.map((m) => {
    const spend = Number(spendByM.get(m.id) ?? 0);
    const last = activeByM.get(m.id) ?? null;
    return {
      id: m.id,
      name: m.name,
      slug: m.slug,
      logoUrl: m.logoUrl,
      plan: m.plan,
      users: usersByM.get(m.id) ?? 0,
      apps: appsByM.get(m.id) ?? 0,
      spendTracked: spend,
      spendTrackedFormatted: formatInr(spend),
      lastActiveAt: last ? new Date(last).toISOString() : null,
      status: statusOf(m, now),
    };
  });
}

export async function listMerchants(req: Request, q: ListMerchantsQuery) {
  const now = new Date();
  const cursor = q.cursor ? decodeCursor(q.cursor) : undefined;
  const search = q.search?.toLowerCase() ?? null;
  const since12m = twelveMonthsAgoIso(now);
  const activeCutoff = new Date(now.getTime() - ACTIVE_WINDOW_DAYS * 86_400_000);

  return withPlatform(req, async (db) => {
    db.log('list companies and platform KPIs for the staff console');
    const allMerchants = await Merchant.find({ deletedAt: null });
    const allIds = allMerchants.map((m) => m.id);
    const annotated = allMerchants
      .map((m) => ({ m, sortName: m.name.toLowerCase(), status: statusOf(m, now) }))
      .sort((a, b) => (a.sortName < b.sortName ? -1 : a.sortName > b.sortName ? 1 : a.m.id.localeCompare(b.m.id)));

    const searched = search
      ? annotated.filter((x) => x.m.name.toLowerCase().includes(search) || x.m.slug.toLowerCase().includes(search))
      : annotated;

    const counts = { all: searched.length, active: 0, trial: 0, paused: 0 };
    for (const x of searched) {
      if (x.status === 'ACTIVE') counts.active += 1;
      else if (x.status === 'TRIAL') counts.trial += 1;
      else counts.paused += 1;
    }

    let filtered = q.status ? searched.filter((x) => x.status === q.status) : searched;
    if (cursor) {
      filtered = filtered.filter((x) => x.sortName > cursor.sortName || (x.sortName === cursor.sortName && x.m.id > cursor.id));
    }
    const hasMore = filtered.length > q.limit;
    const pageEntries = hasMore ? filtered.slice(0, q.limit) : filtered;
    const last = pageEntries[pageEntries.length - 1];

    const [items, spendAgg, auditAgg, intIssues, taskIssues] = await Promise.all([
      hydrateItems(db, 'hydrate page companies', pageEntries.map((x) => x.m), now),
      allIds.length
        ? SpendRecord.aggregate<{ total: number }>([
            { $match: { merchantId: { $in: allIds }, periodStart: { $gte: since12m } } },
            { $group: { _id: null, total: { $sum: '$amount' } } },
          ])
        : Promise.resolve([]),
      allIds.length
        ? AuditLog.aggregate<{ _id: string; last: Date }>([
            { $match: { merchantId: { $in: allIds }, action: { $not: /^platform\./ } } },
            { $group: { _id: '$merchantId', last: { $max: '$createdAt' } } },
          ])
        : Promise.resolve([]),
      allIds.length ? Integration.countDocuments({ merchantId: { $in: allIds }, status: 'NEEDS_ATTENTION' }) : Promise.resolve(0),
      allIds.length ? ExecutionTask.countDocuments({ merchantId: { $in: allIds }, status: 'FAILED' }) : Promise.resolve(0),
    ]);

    const activeThisWeek = auditAgg.filter((r) => new Date(r.last).getTime() > activeCutoff.getTime()).length;
    const spendTracked = Number(spendAgg[0]?.total ?? 0);

    return {
      items,
      nextCursor: hasMore && last ? encodeCursor(last.sortName, last.m.id) : null,
      kpis: {
        companies: allMerchants.length,
        activeThisWeek,
        spendTracked,
        openIssues: intIssues + taskIssues,
      },
      counts,
    };
  });
}

/** One company in the list's shape (after pause / resume). */
export async function getMerchantItem(req: Request, id: string): Promise<MerchantItem> {
  const merchant = await Merchant.findOne({ _id: id, deletedAt: null });
  if (!merchant) throw notFound('Company not found');
  const [item] = await withPlatform(req, (db) => hydrateItems(db, 'read one company after a status change', [merchant]));
  return item;
}

/**
 * Pause or resume a company. Updates the flag, sends the OWNERs' notification (with the reason),
 * writes a row in the company's own audit log, and writes the platform audit row (merchantId null).
 * Audit meta holds ids only: the reason goes to the owners, not into the log.
 */
export async function setPaused(req: Request, id: string, paused: boolean, reason: string) {
  await withTenant(id, async () => {
    logPlatformQuery(req, paused ? 'platform.pause.lock' : 'platform.resume.lock', id);
    const locked = await Merchant.findOne({ _id: id, deletedAt: null });
    if (!locked) throw notFound('Company not found');
    if (locked.paused === paused) {
      throw paused
        ? new AppError(409, 'ALREADY_PAUSED', 'This company is already paused')
        : new AppError(409, 'NOT_PAUSED', 'This company is not paused');
    }
    logPlatformQuery(req, paused ? 'platform.pause.update' : 'platform.resume.update', id);
    const updated = await Merchant.findOneAndUpdate(
      { _id: id, deletedAt: null, paused: !paused },
      { $set: { paused } },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throw paused
        ? new AppError(409, 'ALREADY_PAUSED', 'This company is already paused')
        : new AppError(409, 'NOT_PAUSED', 'This company is not paused');
    }

    const owners = await Membership.find({ merchantId: id, role: 'OWNER' }).select('userId');
    const title = paused ? 'SpendWise paused your company' : 'SpendWise resumed your company';
    await notify(owners.map((o) => o.userId), paused ? 'company.paused' : 'company.resumed', title, reason);

    const who = { actorId: req.user.id, requestId: req.requestId ?? null };
    await writeAudit({ ...who, merchantId: id }, paused ? 'platform.merchant.pause' : 'platform.merchant.resume',
      'Merchant', id, title, { merchantId: id });
    await writeAudit({ ...who, merchantId: null }, paused ? 'merchant.pause' : 'merchant.resume',
      'Merchant', id, `${paused ? 'Paused' : 'Resumed'} company ${locked.slug}`, { merchantId: id, paused });
  });

  return getMerchantItem(req, id);
}

/**
 * A 30-minute read-only token for one company. The jti row lets auth check the token and lets
 * tenant log 'SpendWise staff viewed your company' once.
 */
export async function startImpersonation(req: Request, id: string) {
  logPlatformQuery(req, 'platform.impersonate.lookup', id);
  const merchant = await Merchant.findOne({ _id: id, deletedAt: null }).select('slug');
  if (!merchant) throw notFound('Company not found');

  const jti = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + IMPERSONATION_TTL_SECONDS * 1000);
  logPlatformQuery(req, 'platform.impersonate.record', id);
  await PlatformImpersonation.create({
    _id: jti,
    staffId: req.user.id,
    merchantId: id,
    expiresAt,
  });
  await writeAudit(
    { merchantId: null, actorId: req.user.id, requestId: req.requestId ?? null },
    'platform.impersonate', 'Merchant', id, `Opened company ${merchant.slug} read-only`, { merchantId: id },
  );

  return { token: signImpersonationToken(req.user.id, id, jti), slug: merchant.slug, expiresAt: expiresAt.toISOString() };
}
