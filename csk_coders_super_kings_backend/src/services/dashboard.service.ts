import { formatInr } from '../lib/money';
import type { TenantDb } from '../lib/tenant';
import { App, AppSeat, Approval, Connector, Contract, Employee, Merchant, Saving, Subscription, User, Vendor } from '../models';
import type { Role } from '../models/Membership';
import { savingsStages } from './savings.service';

/** Seats with no activity for this long count as "rarely used". */
export const RARELY_USED_DAYS = 30;
/** A renewal with this many days or fewer left "needs a decision". */
export const DECISION_WITHIN_DAYS = 14;
/** The cancel-by date is this many days before an app's renewal date. */
export const NOTICE_DAYS = 30;
/** An open idea at or above this many rupees a year counts as "high-saving". */
export const HIGH_SAVING = 100_000;

const n = (value: number) => value.toLocaleString('en-IN');
const appsLabel = (count: number) => `${n(count)} ${count === 1 ? 'app' : 'apps'}`;
const pct1 = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

const addDaysIso = (days: number, now = new Date()): string =>
  new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);

/**
 * The home-page numbers for the current company.
 * Retired apps no longer count.
 * "Same numbers as /api/savings/stages": the stages come from the same function.
 */
export async function dashboardSummary(db: TenantDb) {
  const now = new Date();
  const today = addDaysIso(0, now);
  const d60 = addDaysIso(60, now);
  const dDecision = addDaysIso(DECISION_WITHIN_DAYS, now);
  const d7 = addDaysIso(7, now);
  const cutoff = new Date(now.getTime() - RARELY_USED_DAYS * 86_400_000);

  const [allApps, vendors, allSeats, employees, dupAgg, stages, merchant, connectors, sampleEmp] = await Promise.all([
    App.find(db.scope({})).select('status annualCost seatsPurchased seatsUsed renewalDate updatedAt'),
    db.count(Vendor, { mergedIntoId: null }),
    AppSeat.find(db.scope({})).select('appId employeeId lastActiveAt'),
    Employee.find(db.scope({})).select('status'),
    Saving.aggregate<{ n: number; amount: number }>([
      { $match: { merchantId: db.merchantId, type: 'DUPLICATE_APP', status: { $ne: 'REJECTED' } } },
      { $group: { _id: null, n: { $sum: 1 }, amount: { $sum: '$amount' } } },
    ]),
    savingsStages(db),
    Merchant.findById(db.merchantId),
    Connector.find(db.scope({ status: 'CONNECTED' })).select('lastSyncAt'),
    Employee.exists(db.scope({ email: { $regex: /@sample-data\.example$/i } })),
  ]);

  const liveApps = allApps.filter((a) => a.status !== 'RETIRED');
  const appById = new Map(liveApps.map((a) => [a.id, a]));
  const empStatus = new Map(employees.map((e) => [e.id, e.status]));

  let spend = 0;
  let purchased = 0;
  let used = 0;
  let unused = 0;
  let unusedCost = 0;
  let renewing60 = 0;
  let decideSoon = 0;
  let renewing7 = 0;

  for (const a of liveApps) {
    spend += a.annualCost;
    purchased += a.seatsPurchased;
    used += a.seatsUsed;
    const free = Math.max(a.seatsPurchased - a.seatsUsed, 0);
    unused += free;
    if (a.seatsPurchased > 0) unusedCost += (free * a.annualCost) / a.seatsPurchased;
    if (a.renewalDate && a.renewalDate >= today) {
      if (a.renewalDate <= d60) renewing60 += 1;
      if (a.renewalDate <= dDecision) decideSoon += 1;
      if (a.renewalDate <= d7) renewing7 += 1;
    }
  }

  let rarely = 0;
  let rarelyAmount = 0;
  let leavers = 0;
  let leaversAmount = 0;
  for (const s of allSeats) {
    const app = appById.get(s.appId);
    const status = empStatus.get(s.employeeId);
    if (!app || !status) continue;
    const per = app.seatsPurchased > 0 ? app.annualCost / app.seatsPurchased : 0;
    if (status === 'INACTIVE') {
      leavers += 1;
      leaversAmount += per;
    } else if (status === 'ACTIVE' && (!s.lastActiveAt || s.lastActiveAt.getTime() < cutoff.getTime())) {
      rarely += 1;
      rarelyAmount += per;
    }
  }

  const syncDates = [
    ...connectors.map((c) => c.lastSyncAt).filter((d): d is Date => !!d).map((d) => d.getTime()),
    ...allApps.map((a) => a.updatedAt).filter((d): d is Date => !!d).map((d) => d.getTime()),
  ];
  const lastSyncMs = syncDates.length ? Math.max(...syncDates) : null;

  const dup = dupAgg[0] ?? { n: 0, amount: 0 };
  const t = { apps: liveApps.length, vendors, spend, purchased, used, unused, unused_cost: unusedCost, renewing_60: renewing60, decide_soon: decideSoon, renewing_7: renewing7 };

  const base = `/m/${merchant?.slug ?? ''}`;
  const found = stages.identified.amount;
  const inUsePct = pct1(t.used, t.purchased);

  const five = [
    {
      n: 1,
      question: 'What software are we paying for?',
      answer: `${appsLabel(t.apps)} · ${formatInr(t.spend)} a year`,
      href: `${base}/applications`,
    },
    {
      n: 2,
      question: 'Who is using it?',
      answer: `${n(t.used)} of ${n(t.purchased)} seats in use (${Math.round(inUsePct)}%)`,
      href: `${base}/usage`,
    },
    {
      n: 3,
      question: 'Are we paying for unused licences?',
      answer: `${n(t.unused)} seats unused · ${formatInr(t.unused_cost)}`,
      href: `${base}/licences?filter=unused`,
    },
    {
      n: 4,
      question: 'What is renewing soon?',
      answer: `${t.renewing_60} in 60 days · ${t.decide_soon} need a decision`,
      href: `${base}/renewals`,
    },
    {
      n: 5,
      question: 'How much can we save?',
      answer: `${formatInr(found)} a year (${pct1(found, t.spend)}%)`,
      href: `${base}/savings-ideas`,
    },
  ];

  const kpis = [
    { key: 'spend', label: 'Yearly software spend', value: formatInr(t.spend), raw: t.spend, note: `${appsLabel(t.apps)} · ${n(t.vendors)} ${t.vendors === 1 ? 'vendor' : 'vendors'}` },
    { key: 'util', label: 'Seats in use', value: `${Math.round(inUsePct)}%`, raw: inUsePct, note: `${n(t.used)} of ${n(t.purchased)} seats` },
    { key: 'save', label: 'Savings found', value: formatInr(found), raw: found, note: `${pct1(found, t.spend)}% of spend` },
    { key: 'ren', label: 'Renewing soon', value: String(t.renewing_60), raw: t.renewing_60, note: `${t.renewing_7} need a decision this week` },
  ];

  const wasteRows = [
    { key: 'unused', label: 'Seats nobody uses', unit: 'seats', count: t.unused, amount: t.unused_cost },
    { key: 'rarely-used', label: 'Rarely used', unit: 'seats', count: rarely, amount: rarelyAmount },
    { key: 'duplicate-tools', label: 'Tools doing the same job', unit: 'overlaps', count: dup.n, amount: dup.amount },
    { key: 'leavers', label: 'People who have left', unit: 'seats', count: leavers, amount: leaversAmount },
  ];
  const largest = Math.max(...wasteRows.map((r) => r.amount), 0);
  const waste = wasteRows.map((r) => ({
    ...r,
    amountFormatted: formatInr(r.amount),
    pct: largest > 0 ? Math.round((r.amount / largest) * 100) : 0,
    href: `${base}/savings-ideas?waste=${r.key}`,
  }));

  return {
    five,
    kpis,
    waste,
    savingsStages: stages,
    lastSyncedAt: lastSyncMs !== null ? new Date(lastSyncMs).toISOString() : null,
    // The same numbers without the text, for screens that format them themselves
    totals: {
      companyName: merchant?.name ?? '',
      isSample: sampleEmp !== null,
      apps: t.apps,
      vendors: t.vendors,
      yearlySpend: t.spend,
      seatsPurchased: t.purchased,
      seatsUsed: t.used,
      unusedSeats: t.unused,
      unusedValue: t.unused_cost,
      renewingIn60Days: t.renewing_60,
      needDecision: t.decide_soon,
      renewingIn7Days: t.renewing_7,
    },
  };
}

export type NextStepColour = 'red' | 'amber' | 'indigo';
export interface NextStep {
  tag: string;
  colour: NextStepColour;
  text: string;
  action: string;
  href: string;
}

/**
 * Up to 3 things for this person to do, in this order:
 * 1. an app whose cancel-by date is within 2 days, 2. approvals waiting on them, 3. the newest high-saving idea.
 */
export async function nextSteps(db: TenantDb, who: { id: string; role: Role }): Promise<NextStep[]> {
  const [merchant, apps, subs, contracts] = await Promise.all([
    Merchant.findById(db.merchantId).select('slug'),
    App.find(db.scope({ status: { $ne: 'RETIRED' } })).select('name annualCost renewalDate'),
    Subscription.find(db.scope({})).select('appId renewalDate noticeDays'),
    Contract.find(db.scope({})).select('appId noticeDays renewalDate endDate'),
  ]);
  const base = `/m/${merchant?.slug ?? ''}`;
  const items: NextStep[] = [];

  const todayMs = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  const subByApp = new Map(subs.map((s) => [s.appId, s]));
  const latestContractByApp = new Map<string, Contract>();
  for (const c of contracts) {
    if (!c.appId) continue;
    const prev = latestContractByApp.get(c.appId);
    const curKey = c.renewalDate ?? c.endDate ?? '';
    const prevKey = prev ? (prev.renewalDate ?? prev.endDate ?? '') : '';
    if (!prev || curKey > prevKey) latestContractByApp.set(c.appId, c);
  }

  const dueCandidates: { id: string; name: string; annualCost: number; days: number }[] = [];
  for (const a of apps) {
    const sub = subByApp.get(a.id);
    const contract = latestContractByApp.get(a.id);
    const renewal = sub?.renewalDate ?? a.renewalDate;
    if (!renewal) continue;
    const notice = contract?.noticeDays ?? sub?.noticeDays ?? NOTICE_DAYS;
    const days = Math.round((Date.parse(`${renewal}T00:00:00Z`) - todayMs) / 86_400_000) - notice;
    if (days >= 0 && days <= 2) dueCandidates.push({ id: a.id, name: a.name, annualCost: a.annualCost, days });
  }
  dueCandidates.sort((x, y) => x.days - y.days || y.annualCost - x.annualCost);
  const due = dueCandidates[0];
  if (due) {
    const when = due.days === 0 ? 'today' : due.days === 1 ? 'tomorrow' : 'in 2 days';
    items.push({
      tag: due.days === 0 ? 'Due today' : due.days === 1 ? 'Due tomorrow' : 'Due in 2 days',
      colour: 'red',
      text: `${due.name} notice period ends ${when}. Decide whether to renew.`,
      action: 'Review',
      href: `${base}/renewals?app=${due.id}`,
    });
  }

  // An approval waits on a whole role, or on one named person
  const user = await User.findById(who.id).select('name');
  const waiting = await db.find(Approval, {
    status: 'IN_APPROVAL',
    $or: [{ currentStepRole: who.role }, ...(user ? [{ currentStepName: user.name }] : [])],
  });
  if (waiting.length > 0) {
    const total = waiting.reduce((sum, a) => sum + a.amount, 0);
    items.push({
      tag: 'Waiting on you',
      colour: 'amber',
      text: `${waiting.length} ${waiting.length === 1 ? 'saving needs' : 'savings need'} your approval, worth ${formatInr(total)} a year.`,
      action: 'Open approvals',
      href: `${base}/approvals`,
    });
  }

  const idea = await Saving.findOne(db.scope({ status: 'OPEN', amount: { $gte: HIGH_SAVING } }))
    .sort({ createdAt: -1, amount: -1 });
  if (idea) {
    items.push({
      tag: 'New',
      colour: 'indigo',
      text: `${idea.title}: could save ${formatInr(idea.amount)} a year.`,
      action: 'See saving',
      href: `${base}/savings-ideas?saving=${idea.id}`,
    });
  }

  return items.slice(0, 3);
}
