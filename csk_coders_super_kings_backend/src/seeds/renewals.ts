import type { TenantDb } from '../lib/tenant';
import { App, AppSeat, Contract, Merchant, Recommendation, RenewalDecision, Subscription, User } from '../models';
import { rescheduleReminders } from '../services/contracts.service';
import { createApprovals, type Who } from '../services/approvals.service';
import { syncFromApps } from '../services/subscriptions.service';
import { IDEA_OWNERS, type IdeaOwner } from './recommendations';

interface BoardRow {
  app: string;
  /** Older seed names, renamed to the board's. */
  from?: string[];
  renewInDays: number;
  noticeDays: number;
  yearlyCost: number;
  usePct: number;
  owner: IdeaOwner;
}

const BOARD: BoardRow[] = [
  { app: 'Zoom Business', renewInDays: 4, noticeDays: 7, yearlyCost: 640_000, usePct: 41, owner: 'Arun K.' },
  { app: 'Adobe Creative Cloud', from: ['Creative Cloud for teams'], renewInDays: 11, noticeDays: 30, yearlyCost: 1_180_000, usePct: 63, owner: 'Meera S.' },
  { app: 'Slack Business+', from: ['Slack'], renewInDays: 19, noticeDays: 15, yearlyCost: 270_000, usePct: 92, owner: 'Arun K.' },
  { app: 'DocuSign Business', renewInDays: 31, noticeDays: 30, yearlyCost: 270_000, usePct: 37, owner: 'Kavya L.' },
  { app: 'Salesforce Sales Cloud', from: ['Sales Cloud'], renewInDays: 42, noticeDays: 30, yearlyCost: 4_200_000, usePct: 88, owner: 'Priya N.' },
  { app: 'Miro Business', renewInDays: 47, noticeDays: 30, yearlyCost: 310_000, usePct: 29, owner: 'Meera S.' },
];

/** The seeded ideas sent for approval, so these rows read "Being approved". */
const SENT: { app: string; action: Recommendation['action'] }[] = [
  { app: 'Zoom Business', action: 'CONSOLIDATE' },
  { app: 'Adobe Creative Cloud', action: 'DOWNGRADE' },
  { app: 'Miro Business', action: 'CANCEL' },
];

const DAY_MS = 86_400_000;

async function todayInTz(merchantId: string): Promise<string> {
  const tz = (await Merchant.findById(merchantId).select('timeZone'))?.timeZone ?? 'Asia/Kolkata';
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
}

const addDaysIso = (baseIso: string, days: number) =>
  new Date(Date.parse(`${baseIso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * Sets one subscription's renewal, notice period, cost and owner, and its paid seats so that the seats used
 * in the last 30 days come to `usePct` (seat activity itself is left alone: People and Usage read it).
 */
async function setRenewal(
  db: TenantDb,
  todayIso: string,
  appId: string,
  r: { renewInDays: number; noticeDays: number; yearlyCost?: number; usePct?: number; ownerId?: string | null },
) {
  const renewalDate = addDaysIso(todayIso, r.renewInDays);
  const subPatch: Record<string, unknown> = { renewalDate, noticeDays: r.noticeDays, status: 'ACTIVE' };
  if (r.yearlyCost !== undefined) subPatch.yearlyCost = r.yearlyCost;
  if (r.ownerId) subPatch.ownerUserId = r.ownerId;
  await db.updateOne(Subscription, { appId }, { $set: subPatch });

  // A linked contract's notice period wins on Renewals (and drives the Contracts screen's reminders): keep them the same
  for (const c of await db.find(Contract, { appId })) {
    if (c.noticeDays === r.noticeDays) continue;
    await db.updateOne(Contract, { _id: c.id }, { $set: { noticeDays: r.noticeDays } });
    c.noticeDays = r.noticeDays;
    await rescheduleReminders(db, c);
  }
  if (r.usePct === undefined) return;

  const [app, sub, seatDocs] = await Promise.all([
    db.findById(App, appId),
    db.findOne(Subscription, { appId }),
    db.find(AppSeat, { appId }),
  ]);
  if (!app || !sub) return;

  const cutoff30 = Date.now() - 30 * DAY_MS;
  const hasSeats = seatDocs.length > 0;
  const used = hasSeats
    ? seatDocs.filter((se) => se.lastActiveAt && se.lastActiveAt.getTime() >= cutoff30).length
    : app.seatsUsed;

  if (used > 0) {
    const paid = Math.max(used, Math.round((used * 100) / r.usePct));
    await db.updateOne(Subscription, { _id: sub.id }, { $set: { seatsPaid: paid } });
    sub.seatsPaid = paid;
  } else if (!hasSeats && sub.seatsPaid > 0) {
    await db.updateOne(App, { _id: app.id }, { $set: { seatsUsed: Math.round((sub.seatsPaid * r.usePct) / 100) } });
  }
  const pricePerSeat = sub.seatsPaid > 0 ? Math.round((sub.yearlyCost / sub.seatsPaid) * 100) / 100 : 0;
  await db.updateOne(Subscription, { _id: sub.id }, { $set: { pricePerSeat } });
}

/**
 * Keeps `keepAt` other renewals inside 61-90 days (in date order) and pushes the rest of the next 90 days further out.
 */
async function spreadOthers(db: TenantDb, todayIso: string, boardAppIds: string[], keepAt: number[]) {
  const cutoff90 = addDaysIso(todayIso, 90);
  const excluded = new Set(boardAppIds);
  const [subs, apps] = await Promise.all([
    db.find(Subscription, { status: 'ACTIVE', renewalDate: { $ne: null } }),
    App.find(db.scope({ status: { $ne: 'RETIRED' } })).select('_id'),
  ]);
  const liveApps = new Set(apps.map((a) => a.id));
  const others = subs
    .filter((s) => liveApps.has(s.appId) && !excluded.has(s.appId) && s.renewalDate)
    .sort((a, b) => {
      const aIn90 = a.renewalDate! <= cutoff90 ? 1 : 0;
      const bIn90 = b.renewalDate! <= cutoff90 ? 1 : 0;
      return bIn90 - aIn90 || a.renewalDate!.localeCompare(b.renewalDate!) || a.appId.localeCompare(b.appId);
    });

  for (const [i, o] of others.entries()) {
    if (i < keepAt.length) {
      await db.updateOne(Subscription, { _id: o.id }, { $set: { renewalDate: addDaysIso(todayIso, keepAt[i]!) } });
    } else if (o.renewalDate! <= cutoff90) {
      await db.updateOne(Subscription, { _id: o.id }, { $set: { renewalDate: addDaysIso(todayIso, 91 + ((i * 11) % 200)) } });
    }
  }
}

async function appIdByName(db: TenantDb, name: string): Promise<string | null> {
  const app = await App.findOne(db.scope({ name })).sort({ createdAt: 1 }).select('_id');
  return app?.id ?? null;
}

/** Acme: the Renewals design board. `admin` sends the three ideas for approval. */
export async function addRenewalsBoardData(db: TenantDb, admin: Who) {
  await syncFromApps(db);
  const todayIso = await todayInTz(db.merchantId);

  const owners = new Map<string, string>();
  for (const [label, o] of Object.entries(IDEA_OWNERS)) {
    const u = await User.findOne({ email: o.email });
    if (u) owners.set(label, u.id);
  }

  const boardIds: string[] = [];
  for (const row of BOARD) {
    for (const old of row.from ?? []) {
      await db.updateMany(App, { name: old }, { $set: { name: row.app } });
    }
    const appId = await appIdByName(db, row.app);
    if (!appId) continue;
    boardIds.push(appId);
    await setRenewal(db, todayIso, appId, { ...row, ownerId: owners.get(row.owner) ?? null });
  }
  await spreadOthers(db, todayIso, boardIds, [62, 68, 75, 81, 88]);

  // Ideas seeded before the renames: link each to its app when exactly one app has that name
  const allApps = await App.find(db.scope({})).select('name');
  const byName = new Map<string, string[]>();
  for (const a of allApps) {
    byName.set(a.name, [...(byName.get(a.name) ?? []), a.id]);
  }
  const uniqueAppByName = new Map<string, string>();
  for (const [name, ids] of byName) {
    if (ids.length === 1) uniqueAppByName.set(name, ids[0]!);
  }
  const unlinkedRecs = await db.find(Recommendation, { appId: null, appLabel: { $ne: null } });
  for (const rec of unlinkedRecs) {
    const matchedId = rec.appLabel ? uniqueAppByName.get(rec.appLabel) : undefined;
    if (matchedId) await db.updateOne(Recommendation, { _id: rec.id }, { $set: { appId: matchedId } });
  }

  // Zoom, Adobe and Miro: their ideas are in approval
  const toSend: string[] = [];
  for (const s of SENT) {
    const rec = await db.findOne(Recommendation, { appLabel: s.app, action: s.action, status: 'OPEN' });
    if (rec) toSend.push(rec.id);
  }
  if (toSend.length) await createApprovals(db, admin, toSend);

  // Slack: Arun decided to renew as is, two days ago
  const slack = await appIdByName(db, 'Slack Business+');
  const arun = owners.get('Arun K.');
  if (slack && arun) {
    const sub = await db.findOne(Subscription, { appId: slack });
    if (sub?.renewalDate) {
      await db.create(RenewalDecision, {
        appId: slack, renewalDate: sub.renewalDate, choice: 'RENEW', decidedBy: arun,
        note: 'Everyone uses it; the price is the same as last year.',
        decidedAt: new Date(Date.now() - 2 * DAY_MS),
      });
    }
  }
}

/** Any other company: three renewals (one past its notice date, one needing a decision, one later). */
export async function addRenewalsData(db: TenantDb) {
  await syncFromApps(db);
  const todayIso = await todayInTz(db.merchantId);
  const [subs, apps] = await Promise.all([
    Subscription.find(db.scope({ status: 'ACTIVE' })).sort({ yearlyCost: -1, appId: 1 }),
    App.find(db.scope({ status: { $ne: 'RETIRED' } })).select('_id'),
  ]);
  const liveApps = new Set(apps.map((a) => a.id));
  const picks = subs.filter((s) => liveApps.has(s.appId)).slice(0, 3);
  const plan = [
    { renewInDays: 20, noticeDays: 30 },
    { renewInDays: 35, noticeDays: 30 },
    { renewInDays: 75, noticeDays: 30 },
  ];
  for (const [i, p] of picks.entries()) await setRenewal(db, todayIso, p.appId, plan[i]!);
  await spreadOthers(db, todayIso, picks.map((p) => p.appId), []);
}
