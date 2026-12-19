import { writeAudit } from '../../lib/audit';
import { notFound } from '../../lib/errors';
import { formatInr, moneyOut } from '../../lib/money';
import { paginate } from '../../lib/pagination';
import type { TenantDb } from '../../lib/tenant';
import {
  Anomaly,
  App,
  Application,
  DiscoveryEvent,
  RenewalQuote,
  SpendRecord,
  Subscription,
  User,
  Vendor,
  VendorInvoice,
} from '../../models';
import type { AnomalyStatus, AnomalyType } from '../../models/Anomaly';

/** A bill this much above the 3-month average is unusual. */
export const SPEND_THRESHOLD = 0.25;
/** Bills and quotes older than this are not looked at again. */
const LOOKBACK_DAYS = 120;
/** A price on a bill this far from the contract's is a mismatch (rounding on bills is normal). */
const PRICE_TOLERANCE = 0.01;
const DAY_MS = 86_400_000;

interface Finding {
  type: AnomalyType;
  fingerprint: string;
  appId: string | null;
  applicationId: string | null;
  vendorId: string | null;
  subject: string;
  noticed: string;
  change: string;
  changePct: number | null;
  amount: number | null;
  details: Record<string, unknown>;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthYear = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const pct = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n)}%`;
const count = (n: number) => n.toLocaleString('en-IN');

const subjectOf = (appName: string, vendorName?: string | null) =>
  !vendorName || appName.toLowerCase().includes(vendorName.toLowerCase()) ? appName : `${vendorName} ${appName}`;

const prevMonthIsos = (periodStartIso: string): string[] => {
  const [y, m] = periodStartIso.split('-').map(Number);
  return [1, 2, 3].map((k) => new Date(Date.UTC(y!, m! - 1 - k, 1)).toISOString().slice(0, 10));
};

async function rules(db: TenantDb, now: Date): Promise<Finding[]> {
  const lookbackIso = new Date(now.getTime() - LOOKBACK_DAYS * DAY_MS).toISOString().slice(0, 10);
  const yearAgo = new Date(now.getTime() - 365 * DAY_MS);

  const [apps, vendors, quotes, invoices, spendRecords, subs, cardEvents, applications] = await Promise.all([
    App.find(db.scope({})).select('name status vendorId applicationId seatsPurchased annualCost'),
    Vendor.find(db.scope({})).select('name'),
    RenewalQuote.find(db.scope({ quotedOn: { $gte: lookbackIso } })).sort({ quotedOn: -1, createdAt: -1 }),
    db.find(VendorInvoice, {}),
    db.find(SpendRecord, {}),
    Subscription.find(db.scope({ status: 'ACTIVE' })).sort({ createdAt: 1 }).select('appId seatsPaid pricePerSeat'),
    DiscoveryEvent.find(db.scope({ source: 'CARD', amount: { $ne: null }, occurredAt: { $gte: yearAgo } })).select(
      'applicationId amount occurredAt',
    ),
    Application.find(db.scope({})).select('name'),
  ]);

  const appById = new Map(apps.map((a) => [a.id, a]));
  const vendorNameById = new Map(vendors.map((v) => [v.id, v.name]));
  const applicationById = new Map(applications.map((ap) => [ap.id, ap]));

  const out: Finding[] = [];

  // 1. PRICE_TREND: the newest quote for each non-retired app is above current annual cost
  const seenQuoteApp = new Set<string>();
  for (const q of quotes) {
    if (seenQuoteApp.has(q.appId)) continue;
    seenQuoteApp.add(q.appId);
    const app = appById.get(q.appId);
    if (!app || app.status === 'RETIRED') continue;
    const current = Number(app.annualCost);
    const quoted = Number(q.quotedAmount);
    if (!(current > 0 && quoted > current)) continue;
    const vendorName = app.vendorId ? vendorNameById.get(app.vendorId) : undefined;
    const changePct = ((quoted - current) / current) * 100;
    out.push({
      type: 'PRICE_TREND',
      fingerprint: `PRICE_TREND:quote:${q.id}`,
      appId: app.id,
      applicationId: null,
      vendorId: app.vendorId ?? null,
      subject: subjectOf(app.name, vendorName),
      noticed: `Renewal quote is ${formatInr(quoted)} a year, up from ${formatInr(current)}`,
      change: pct(changePct),
      changePct,
      amount: Math.round((quoted - current) * 100) / 100,
      details: { quoteId: q.id, quoted, current, quotedOn: q.quotedOn },
    });
  }

  // Monthly sums by app for SPEND_ANOMALY baseline
  const invSumByAppMonth = new Map<string, number>();
  for (const inv of invoices) {
    const k = `${inv.appId}|${inv.periodStart}`;
    invSumByAppMonth.set(k, (invSumByAppMonth.get(k) ?? 0) + Number(inv.amount));
  }
  const spendSumByAppMonth = new Map<string, number>();
  for (const sr of spendRecords) {
    if (!sr.appId) continue;
    const k = `${sr.appId}|${sr.periodStart}`;
    spendSumByAppMonth.set(k, (spendSumByAppMonth.get(k) ?? 0) + Number(sr.amount));
  }

  const subByApp = new Map<string, { seatsPaid: number; pricePerSeat: number }>();
  for (const s of subs) {
    if (!subByApp.has(s.appId)) subByApp.set(s.appId, { seatsPaid: s.seatsPaid, pricePerSeat: s.pricePerSeat });
  }

  // 2 & 3. SPEND_ANOMALY and CONTRACT_MISMATCH
  for (const inv of invoices) {
    if (inv.periodStart < lookbackIso || !inv.appId) continue;
    const app = appById.get(inv.appId);
    if (!app) continue;
    const vendorName = app.vendorId ? vendorNameById.get(app.vendorId) : undefined;
    const subject = subjectOf(app.name, vendorName);
    const resolvedVendorId = inv.vendorId ?? app.vendorId ?? null;

    // 2. SPEND_ANOMALY
    const prevTotals: number[] = [];
    for (const mIso of prevMonthIsos(inv.periodStart)) {
      const k = `${inv.appId}|${mIso}`;
      if (invSumByAppMonth.has(k)) prevTotals.push(invSumByAppMonth.get(k)!);
      else if (spendSumByAppMonth.has(k)) prevTotals.push(spendSumByAppMonth.get(k)!);
    }
    if (prevTotals.length >= 1) {
      const avg = prevTotals.reduce((a, b) => a + b, 0) / prevTotals.length;
      const amount = Number(inv.amount);
      if (avg > 0 && amount > avg * (1 + SPEND_THRESHOLD)) {
        const changePct = ((amount - avg) / avg) * 100;
        out.push({
          type: 'SPEND_ANOMALY',
          fingerprint: `SPEND_ANOMALY:invoice:${inv.id}`,
          appId: inv.appId,
          applicationId: null,
          vendorId: resolvedVendorId,
          subject,
          noticed: `${monthYear(inv.periodStart)} bill is ${formatInr(amount)}, against a 3-month average of ${formatInr(avg)}`,
          change: pct(changePct),
          changePct,
          amount: Math.round((amount - avg) * 100) / 100,
          details: { invoiceId: inv.id, amount, average: Math.round(avg * 100) / 100, months: prevTotals.length, period: inv.periodStart },
        });
      }
    }

    // 3. CONTRACT_MISMATCH
    const sub = subByApp.get(app.id);
    const contractSeats = sub?.seatsPaid ?? app.seatsPurchased;
    const contractPrice = sub && sub.pricePerSeat > 0 ? Number(sub.pricePerSeat) : null;
    const seatYear = app.seatsPurchased > 0 ? Number(app.annualCost) / app.seatsPurchased : 0;

    if (inv.seats !== null && inv.seats !== contractSeats) {
      const extra = inv.seats - contractSeats;
      out.push({
        type: 'CONTRACT_MISMATCH',
        fingerprint: `CONTRACT_MISMATCH:invoice:${inv.id}:seats`,
        appId: inv.appId,
        applicationId: null,
        vendorId: resolvedVendorId,
        subject,
        noticed: `${monthYear(inv.periodStart)} bill lists ${count(inv.seats)} seats; the contract has ${count(contractSeats)}`,
        change: `${extra > 0 ? '+' : ''}${count(extra)} seats`,
        changePct: contractSeats > 0 ? (extra / contractSeats) * 100 : null,
        amount: extra > 0 ? Math.round(extra * seatYear * 100) / 100 : 0,
        details: { invoiceId: inv.id, billSeats: inv.seats, contractSeats, period: inv.periodStart },
      });
    }
    const billPrice = inv.pricePerSeat === null ? null : Number(inv.pricePerSeat);
    if (billPrice !== null && contractPrice !== null && Math.abs(billPrice - contractPrice) > contractPrice * PRICE_TOLERANCE) {
      const changePct = ((billPrice - contractPrice) / contractPrice) * 100;
      out.push({
        type: 'CONTRACT_MISMATCH',
        fingerprint: `CONTRACT_MISMATCH:invoice:${inv.id}:price`,
        appId: inv.appId,
        applicationId: null,
        vendorId: resolvedVendorId,
        subject,
        noticed: `${monthYear(inv.periodStart)} bill charges ${formatInr(billPrice)} a seat; the contract says ${formatInr(contractPrice)}`,
        change: `${pct(changePct)} price`,
        changePct,
        amount: Math.round((billPrice - contractPrice) * (inv.seats ?? contractSeats) * 100) / 100,
        details: { invoiceId: inv.id, billPrice, contractPrice, period: inv.periodStart },
      });
    }
  }

  // 4. SHADOW_SPEND: card payments in last year for an application with no non-retired App
  const linkedAppIds = new Set(apps.filter((a) => a.status !== 'RETIRED' && a.applicationId).map((a) => a.applicationId!));
  const cardByApp = new Map<string, { payments: number; total: number; lastPaid: Date }>();
  for (const ev of cardEvents) {
    if (!ev.applicationId || linkedAppIds.has(ev.applicationId)) continue;
    const ap = applicationById.get(ev.applicationId);
    if (!ap) continue;
    const cur = cardByApp.get(ev.applicationId) ?? { payments: 0, total: 0, lastPaid: ev.occurredAt };
    cur.payments += 1;
    cur.total += Number(ev.amount ?? 0);
    if (ev.occurredAt > cur.lastPaid) cur.lastPaid = ev.occurredAt;
    cardByApp.set(ev.applicationId, cur);
  }
  for (const [applicationId, agg] of cardByApp) {
    if (agg.total <= 0) continue;
    const ap = applicationById.get(applicationId)!;
    out.push({
      type: 'SHADOW_SPEND',
      fingerprint: `SHADOW_SPEND:application:${applicationId}`,
      appId: null,
      applicationId,
      vendorId: null,
      subject: ap.name,
      noticed: `${agg.payments} card ${agg.payments === 1 ? 'payment' : 'payments'} in the last year, and no subscription`,
      change: `${formatInr(agg.total)} on cards`,
      changePct: null,
      amount: agg.total,
      details: { payments: agg.payments, total: agg.total, lastPaid: agg.lastPaid.toISOString().slice(0, 10) },
    });
  }

  return out;
}

/**
 * Runs the 4 rules and saves what they find. A finding seen before keeps its status (checked stays checked)
 * and gets today's numbers; one the data no longer shows is marked resolved and leaves the list.
 * Returns the ids of findings that are new this run (the alerts job tells people about them).
 */
export async function detectAnomalies(db: TenantDb, now = new Date()) {
  const findings = await rules(db, now);
  const fps = findings.map((f) => f.fingerprint);
  const existingRows = fps.length ? await db.find(Anomaly, { fingerprint: { $in: fps } }) : [];
  const existingByFp = new Map(existingRows.map((r) => [r.fingerprint, r]));

  const created: string[] = [];
  for (const f of findings) {
    const changePct = f.changePct === null ? null : Math.round(f.changePct * 100) / 100;
    const hit = existingByFp.get(f.fingerprint);
    if (hit) {
      await db.updateOne(
        Anomaly,
        { _id: hit.id },
        {
          $set: {
            subject: f.subject,
            noticed: f.noticed,
            change: f.change,
            changePct,
            amount: f.amount,
            details: f.details,
            lastSeenAt: now,
            resolvedAt: null,
          },
        },
      );
    } else {
      const row = await db.create(Anomaly, {
        ...f,
        changePct,
        status: 'OPEN',
        detectedAt: now,
        lastSeenAt: now,
        resolvedAt: null,
      });
      created.push(row.id);
      await writeAudit(
        { merchantId: db.merchantId, actorId: null, requestId: null },
        'anomaly.detect',
        'Anomaly',
        row.id,
        `Found: ${f.subject} (${f.type}, ${f.change})`,
        { type: f.type, change: f.change, fingerprint: f.fingerprint },
      );
    }
  }
  const resolved = await db.updateMany(Anomaly, { resolvedAt: null, lastSeenAt: { $lt: now } }, { $set: { resolvedAt: now } });
  return { found: findings.length, created, resolved: Number(resolved.modifiedCount ?? 0) };
}

type WithRelations = Anomaly & {
  checker?: { id: string; name: string } | null;
};

async function attachCheckers(rows: Anomaly[]): Promise<WithRelations[]> {
  const checkerIds = [...new Set(rows.map((a) => a.checkedBy).filter((x): x is string => !!x))];
  const users = checkerIds.length ? await User.find({ _id: { $in: checkerIds } }).select('name') : [];
  const userById = new Map(users.map((u) => [u.id, { id: u.id, name: u.name }]));
  return rows.map((a) => {
    const r = a as WithRelations;
    r.checker = a.checkedBy ? (userById.get(a.checkedBy) ?? null) : null;
    return r;
  });
}

export function toAnomalyDto(a: Anomaly) {
  const r = a as WithRelations;
  return {
    id: a.id,
    type: a.type,
    // The app it is about: a subscription, or (shadow spend) an app found on cards
    app: { id: a.appId ?? a.applicationId, name: a.subject, kind: a.appId ? 'SUBSCRIPTION' : 'APPLICATION' },
    noticed: a.noticed,
    change: a.change,
    changePct: a.changePct,
    amount: a.amount === null ? null : moneyOut(a.amount),
    details: a.details,
    status: a.status,
    checkedAt: a.checkedAt?.toISOString() ?? null,
    checkedBy: r.checker ? { id: r.checker.id, name: r.checker.name } : null,
    detectedAt: a.detectedAt.toISOString(),
  };
}

export interface ListAnomaliesQuery {
  status?: AnomalyStatus;
  type?: AnomalyType;
  limit: number;
  cursor?: string;
  refresh: boolean;
}

/** The findings still showing in the data, newest first, with counts by status. Runs the rules first (live). */
export async function listAnomalies(db: TenantDb, q: ListAnomaliesQuery, now = new Date()) {
  if (q.refresh) await detectAnomalies(db, now);
  const where: Record<string, unknown> = { resolvedAt: null };
  if (q.status) where.status = q.status;
  if (q.type) where.type = q.type;
  const [{ rows, nextCursor }, countAgg] = await Promise.all([
    paginate(Anomaly, { where: db.scope(where), limit: q.limit, cursor: q.cursor }),
    Anomaly.aggregate<{ _id: AnomalyStatus; n: number }>([
      { $match: { merchantId: db.merchantId, resolvedAt: null } },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
  ]);
  const hydrated = await attachCheckers(rows);
  const open = countAgg.find((c) => c._id === 'OPEN')?.n ?? 0;
  const checked = countAgg.find((c) => c._id === 'CHECKED')?.n ?? 0;
  return { items: hydrated.map(toAnomalyDto), nextCursor, counts: { open, checked } };
}

/** Mark as checked (or back to open). Saying the same thing twice changes nothing. */
export async function setChecked(db: TenantDb, id: string, checked: boolean, userId: string) {
  const a = await db.findOne(Anomaly, { _id: id, resolvedAt: null });
  if (!a) throw notFound('Finding not found');
  const before = a.status;
  const to: AnomalyStatus = checked ? 'CHECKED' : 'OPEN';
  if (before !== to) {
    await db.updateOne(
      Anomaly,
      { _id: id },
      { $set: checked ? { status: to, checkedAt: new Date(), checkedBy: userId } : { status: to, checkedAt: null, checkedBy: null } },
    );
  }
  const fresh = (await db.findById(Anomaly, id))!;
  const [hydrated] = await attachCheckers([fresh]);
  return { before, changed: before !== to, anomaly: toAnomalyDto(hydrated) };
}
