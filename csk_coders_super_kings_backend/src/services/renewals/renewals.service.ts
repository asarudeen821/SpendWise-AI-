import { conflict, forbidden, notFound, unprocessable, validation } from '../../lib/errors';
import { formatInr, moneyOut } from '../../lib/money';
import type { TenantDb } from '../../lib/tenant';
import {
  App,
  AppSeat,
  Approval,
  Contract,
  Merchant,
  Recommendation,
  RenewalDecision,
  SpendRecord,
  Subscription,
  User,
  Vendor,
} from '../../models';
import type { RecommendationAction } from '../../models/Recommendation';
import type { RenewalChoice } from '../../models/RenewalDecision';
import { createApprovals, refOf, type Outcome, type Who } from '../approvals.service';
import { takeBackApprovals, UNDO_MINUTES } from '../approvals.undo';
import { dayMonth, fullDate } from '../people/people.service';
import { syncFromApps } from '../subscriptions.service';

export const RENEWAL_WINDOWS = ['30', '60', '90', 'all'] as const;
export type RenewalWindow = (typeof RENEWAL_WINDOWS)[number];
export const RENEWAL_STATUS_FILTERS = ['needs_decision', 'being_approved'] as const;
export type RenewalStatusFilter = (typeof RENEWAL_STATUS_FILTERS)[number];

export type Suggestion = 'RENEW' | 'RENEW_FEWER' | 'RENEGOTIATE' | 'CANCEL';
export type RenewalStatus =
  | 'RENEWING_AS_IS' | 'BEING_APPROVED' | 'CHANGING' | 'CANCELLING' | 'AUTO_RENEWS' | 'NEEDS_DECISION' | 'UPCOMING';

export const DECIDE_WITHIN_DAYS = 30;
export const CANCEL_BELOW_PCT = 35;
export const FEWER_BELOW_PCT = 70;
export const PRICE_RISE_PCT = 5;
export const BIG_COST = 2_000_000;
export const RENEGOTIATE_SHARE = 0.05;
export const RENEWAL_DECISION_RULE = 11;
export const REMINDER_DAYS = [60, 30, 7, 1] as const;

const DAY_MS = 86_400_000;

const SUGGESTION_LABEL: Record<Suggestion, string> = {
  RENEW: 'Renew',
  RENEW_FEWER: 'Renew with fewer seats',
  RENEGOTIATE: 'Renegotiate',
  CANCEL: 'Cancel',
};

export const shortName = (full: string | null) => {
  if (!full) return null;
  const [first = '', ...rest] = full.trim().split(/\s+/);
  const last = rest[rest.length - 1];
  return last ? `${first} ${last.charAt(0)}.` : first;
};

export const renewalFingerprint = (id: string, renewalDate: string) => `rn:${id}:${renewalDate}`;

function todayInZone(tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  }
}

const addDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

const daysBetween = (fromIso: string, toIso: string) =>
  Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY_MS);

function shiftMonths(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 10);
}

interface Row {
  kind: 'APP' | 'CONTRACT';
  id: string;
  app_id: string | null;
  contract_id: string | null;
  app: string;
  vendor: string | null;
  plan: string | null;
  renewal_date: string;
  notice_days: number;
  notice_date: string;
  days_to_notice: number;
  days_to_renewal: number;
  auto_renew: boolean;
  yearly_cost: number;
  seats_paid: number;
  price_per_seat: number;
  used30: number | null;
  last12: number | null;
  prev12: number | null;
  owner_id: string | null;
  owner_name: string | null;
  d_id: string | null;
  d_choice: RenewalChoice | null;
  d_seats: number | null;
  d_note: string | null;
  d_by: string | null;
  d_by_name: string | null;
  d_at: Date | null;
  d_approval_id: string | null;
  d_ap_number: number | null;
  d_ap_status: string | null;
  live_id: string | null;
  live_number: number | null;
  live_status: string | null;
  ideas_saving: number | null;
}

export interface SuggestionOut {
  choice: Suggestion;
  label: string;
  reason: string;
  seats: number | null;
  yearlySaving: { value: number; formatted: string };
}

export interface RenewalItem {
  id: string;
  kind: 'APP' | 'CONTRACT';
  appId: string | null;
  app: string;
  vendor: string | null;
  plan: string | null;
  renewalDate: string;
  noticeDays: number;
  noticeDate: string;
  daysToNotice: number;
  daysToRenewal: number;
  noticePassed: boolean;
  autoRenew: boolean;
  yearlyCost: { value: number; formatted: string };
  seatsPaid: number;
  seatsUsed: number | null;
  usePct: number | null;
  priceChangePct: number | null;
  suggestion: SuggestionOut;
  owner: { id: string; name: string } | null;
  status: RenewalStatus;
  statusLabel: string;
  approval: { id: string; ref: string; status: string } | null;
  decision: {
    id: string;
    choice: RenewalChoice;
    seats: number | null;
    note: string | null;
    decidedBy: { id: string; name: string } | null;
    decidedAt: string;
  } | null;
  ideasSaving: number;
}

export function suggestionFor(x: {
  usePct: number | null;
  seatsPaid: number;
  used: number | null;
  pricePerSeat: number;
  yearlyCost: number;
  priceChangePct: number | null;
}): SuggestionOut {
  const out = (choice: Suggestion, reason: string, saving: number, seats: number | null = null): SuggestionOut => ({
    choice,
    label: SUGGESTION_LABEL[choice],
    reason,
    seats,
    yearlySaving: moneyOut(Math.round(saving)),
  });
  if (x.usePct !== null && x.usePct < CANCEL_BELOW_PCT) {
    return out('CANCEL', `Only ${x.usePct}% of seats were used in the last 30 days.`, x.yearlyCost);
  }
  if (x.usePct !== null && x.usePct < FEWER_BELOW_PCT && x.used !== null) {
    const seats = Math.max(1, Math.ceil(x.used * 1.1));
    if (seats < x.seatsPaid) {
      return out(
        'RENEW_FEWER',
        `${x.used.toLocaleString('en-IN')} of ${x.seatsPaid.toLocaleString('en-IN')} seats were used in the last 30 days. Keep ${seats.toLocaleString('en-IN')}, leaving room to grow.`,
        (x.seatsPaid - seats) * x.pricePerSeat,
        seats,
      );
    }
  }
  if (x.priceChangePct !== null && x.priceChangePct >= PRICE_RISE_PCT) {
    return out('RENEGOTIATE', `The price went up ${x.priceChangePct}% on last year. Ask for last year's rate.`, x.yearlyCost * RENEGOTIATE_SHARE);
  }
  if (x.yearlyCost >= BIG_COST) {
    return out('RENEGOTIATE', `At ${formatInr(x.yearlyCost)} a year it's worth asking for a better price before it renews.`, x.yearlyCost * RENEGOTIATE_SHARE);
  }
  return out('RENEW', x.usePct === null ? 'Nothing suggests a change.' : `${x.usePct}% of seats are in use. Renew as it is.`, 0);
}

function toItem(r: Row): RenewalItem {
  const usePct = r.seats_paid > 0 && r.used30 !== null ? Math.round((Math.min(r.used30, r.seats_paid) / r.seats_paid) * 100) : null;
  const priceChangePct = r.prev12 && r.prev12 > 0 && r.last12 !== null ? Math.round(((r.last12 - r.prev12) / r.prev12) * 100) : null;
  const yearlyCost = Math.round(Number(r.yearly_cost));
  const suggestion = suggestionFor({
    usePct,
    seatsPaid: Number(r.seats_paid),
    used: r.used30 === null ? null : Number(r.used30),
    pricePerSeat: Number(r.price_per_seat),
    yearlyCost,
    priceChangePct,
  });
  const noticePassed = Number(r.days_to_notice) < 0;

  const decisionStands = r.d_id !== null && (r.d_choice === 'RENEW' || (r.d_approval_id !== null && r.d_ap_status !== 'REJECTED'));
  let status: RenewalStatus;
  let approval: RenewalItem['approval'] = null;
  if (decisionStands && r.d_choice === 'RENEW') status = 'RENEWING_AS_IS';
  else if (decisionStands && r.d_ap_status === 'APPROVED') {
    status = r.d_choice === 'CANCEL' ? 'CANCELLING' : 'CHANGING';
    approval = { id: r.d_approval_id!, ref: refOf({ number: Number(r.d_ap_number) }), status: r.d_ap_status };
  } else if (decisionStands) {
    status = 'BEING_APPROVED';
    approval = { id: r.d_approval_id!, ref: refOf({ number: Number(r.d_ap_number) }), status: r.d_ap_status! };
  } else if (r.live_id) {
    status = 'BEING_APPROVED';
    approval = { id: r.live_id, ref: refOf({ number: Number(r.live_number) }), status: r.live_status! };
  } else if (noticePassed) status = 'AUTO_RENEWS';
  else if (Number(r.days_to_notice) <= DECIDE_WITHIN_DAYS) status = 'NEEDS_DECISION';
  else status = 'UPCOMING';

  const statusLabel: Record<RenewalStatus, string> = {
    RENEWING_AS_IS: 'Renewing as is',
    BEING_APPROVED: 'Being approved',
    CHANGING: r.d_seats ? 'Approved: fewer seats' : 'Approved: renegotiate',
    CANCELLING: 'Approved: cancel',
    AUTO_RENEWS: 'Notice date passed: renews automatically',
    NEEDS_DECISION: 'Needs a decision',
    UPCOMING: `Decide by ${dayMonth(r.notice_date)}`,
  };

  return {
    id: r.id,
    kind: r.kind,
    appId: r.app_id,
    app: r.app,
    vendor: r.vendor,
    plan: r.plan,
    renewalDate: r.renewal_date,
    noticeDays: Number(r.notice_days),
    noticeDate: r.notice_date,
    daysToNotice: Number(r.days_to_notice),
    daysToRenewal: Number(r.days_to_renewal),
    noticePassed,
    autoRenew: Boolean(r.auto_renew),
    yearlyCost: moneyOut(yearlyCost),
    seatsPaid: Number(r.seats_paid),
    seatsUsed: r.used30 === null ? null : Number(r.used30),
    usePct,
    priceChangePct,
    suggestion,
    owner: r.owner_id && r.owner_name ? { id: r.owner_id, name: shortName(r.owner_name)! } : null,
    status,
    statusLabel: statusLabel[status],
    approval,
    decision:
      decisionStands && r.d_id
        ? {
            id: r.d_id,
            choice: r.d_choice!,
            seats: r.d_seats,
            note: r.d_note,
            decidedBy: r.d_by ? { id: r.d_by, name: shortName(r.d_by_name) ?? 'Someone' } : null,
            decidedAt: new Date(r.d_at!).toISOString(),
          }
        : null,
    ideasSaving: Math.round(Number(r.ideas_saving ?? 0)),
  };
}

export async function loadRenewals(db: TenantDb, only: string | null = null): Promise<RenewalItem[]> {
  await syncFromApps(db);
  const merchant = await Merchant.findById(db.merchantId).select('timeZone').lean();
  const today = todayInZone(merchant?.timeZone ?? 'Asia/Kolkata');
  const cutoff30 = new Date(Date.now() - 30 * DAY_MS);
  const curMonthStart = `${today.slice(0, 7)}-01`;
  const m12 = shiftMonths(curMonthStart, -12);
  const m24 = shiftMonths(curMonthStart, -24);

  const [subs, apps, vendors, contracts, appSeats, decisions, recs, approvals, spendRecords] = await Promise.all([
    db.find(Subscription, { status: 'ACTIVE', renewalDate: { $ne: null } }).lean(),
    db.find(App, { status: { $ne: 'RETIRED' } }).lean(),
    db.find(Vendor).select('_id name').lean(),
    db.find(Contract).lean(),
    db.find(AppSeat).select('appId lastActiveAt').lean(),
    db.find(RenewalDecision).lean(),
    db.find(Recommendation).select('_id appId status yearlySaving').lean(),
    db.find(Approval).select('_id recommendationId number status createdAt').lean(),
    db.find(SpendRecord, { appId: { $ne: null }, periodStart: { $gte: m24, $lt: curMonthStart } }).select('appId periodStart amount').lean(),
  ]);

  const appById = new Map(apps.map((a) => [a._id, a]));
  const vendorById = new Map(vendors.map((v) => [v._id, v.name]));

  // Latest contract per appId
  const contractByApp = new Map<string, (typeof contracts)[number]>();
  for (const c of contracts) {
    if (!c.appId) continue;
    const prev = contractByApp.get(c.appId);
    const cDate = c.renewalDate ?? c.endDate;
    const prevDate = prev ? (prev.renewalDate ?? prev.endDate) : '';
    if (!prev || cDate > prevDate) contractByApp.set(c.appId, c);
  }

  // Seat activity per appId
  const hasSeatMap = new Set<string>();
  const used30Map = new Map<string, number>();
  for (const se of appSeats) {
    hasSeatMap.add(se.appId);
    if (se.lastActiveAt && new Date(se.lastActiveAt) >= cutoff30) {
      used30Map.set(se.appId, (used30Map.get(se.appId) ?? 0) + 1);
    }
  }

  // Decisions keyed by `${appId ?? contractId}|${renewalDate}`
  const decisionMap = new Map(decisions.map((d) => [`${d.appId ?? d.contractId}|${d.renewalDate}`, d]));
  const approvalById = new Map(approvals.map((a) => [a._id, a]));
  const approvalByRecId = new Map<string, (typeof approvals)[number]>();
  for (const ap of approvals) {
    if (ap.recommendationId && (ap.status === 'IN_APPROVAL' || ap.status === 'CHANGES_REQUESTED')) {
      const prev = approvalByRecId.get(ap.recommendationId);
      if (!prev || new Date(ap.createdAt) > new Date(prev.createdAt)) {
        approvalByRecId.set(ap.recommendationId, ap);
      }
    }
  }

  // Recommendations per appId
  const liveApprovalByApp = new Map<string, (typeof approvals)[number]>();
  const ideasSavingByApp = new Map<string, number>();
  for (const rec of recs) {
    if (!rec.appId) continue;
    if (rec.status === 'OPEN' || rec.status === 'IN_APPROVAL') {
      ideasSavingByApp.set(rec.appId, (ideasSavingByApp.get(rec.appId) ?? 0) + Number(rec.yearlySaving));
    }
    const ap = approvalByRecId.get(rec._id);
    if (ap) {
      const prev = liveApprovalByApp.get(rec.appId);
      if (!prev || new Date(ap.createdAt) > new Date(prev.createdAt)) {
        liveApprovalByApp.set(rec.appId, ap);
      }
    }
  }

  // Spend windows per appId
  const spendByApp = new Map<string, { last12: number; prev12: number }>();
  for (const sr of spendRecords) {
    if (!sr.appId) continue;
    const cur = spendByApp.get(sr.appId) ?? { last12: 0, prev12: 0 };
    if (sr.periodStart >= m12) cur.last12 += Number(sr.amount);
    else cur.prev12 += Number(sr.amount);
    spendByApp.set(sr.appId, cur);
  }

  const baseItems: {
    kind: 'APP' | 'CONTRACT';
    id: string;
    appId: string | null;
    contractId: string | null;
    app: string;
    vendor: string | null;
    plan: string | null;
    renewalDate: string;
    noticeDays: number;
    autoRenew: boolean;
    yearlyCost: number;
    seatsPaid: number;
    pricePerSeat: number;
    used30: number | null;
    ownerId: string | null;
  }[] = [];

  for (const s of subs) {
    const a = appById.get(s.appId);
    if (!a || !s.renewalDate) continue;
    const c = contractByApp.get(a._id);
    const vId = s.vendorId ?? a.vendorId ?? null;
    baseItems.push({
      kind: 'APP',
      id: a._id,
      appId: a._id,
      contractId: null,
      app: a.name,
      vendor: vId ? (vendorById.get(vId) ?? null) : null,
      plan: s.plan,
      renewalDate: s.renewalDate,
      noticeDays: c ? c.noticeDays : s.noticeDays,
      autoRenew: c ? c.autoRenew : true,
      yearlyCost: Number(s.yearlyCost),
      seatsPaid: s.seatsPaid,
      pricePerSeat: Number(s.pricePerSeat),
      used30: hasSeatMap.has(a._id) ? (used30Map.get(a._id) ?? 0) : a.seatsUsed,
      ownerId: s.ownerUserId ?? a.ownerUserId ?? null,
    });
  }

  for (const c of contracts) {
    if (c.appId !== null) continue;
    const vName = vendorById.get(c.vendorId);
    if (!vName) continue;
    baseItems.push({
      kind: 'CONTRACT',
      id: c._id,
      appId: null,
      contractId: c._id,
      app: `${vName} contract`,
      vendor: vName,
      plan: c.reference,
      renewalDate: c.renewalDate ?? c.endDate,
      noticeDays: c.noticeDays ?? 30,
      autoRenew: c.autoRenew,
      yearlyCost: Number(c.value),
      seatsPaid: 0,
      pricePerSeat: 0,
      used30: null,
      ownerId: null,
    });
  }

  const activeItems = baseItems.filter((b) => b.renewalDate >= today && (!only || b.id === only));

  const userIds = new Set<string>();
  for (const b of activeItems) {
    if (b.ownerId) userIds.add(b.ownerId);
    const d = decisionMap.get(`${b.id}|${b.renewalDate}`);
    if (d?.decidedBy) userIds.add(d.decidedBy);
  }
  const users = userIds.size
    ? await User.find({ _id: { $in: [...userIds] } }).select('_id name').lean()
    : [];
  const userById = new Map(users.map((u) => [u._id, u.name]));

  const rows: Row[] = activeItems
    .map((b) => {
      const noticeDate = addDays(b.renewalDate, -b.noticeDays);
      const d = decisionMap.get(`${b.id}|${b.renewalDate}`) ?? null;
      const dap = d?.approvalId ? approvalById.get(d.approvalId) ?? null : null;
      const live = b.appId ? liveApprovalByApp.get(b.appId) ?? null : null;
      const sp = b.appId ? spendByApp.get(b.appId) : undefined;
      return {
        kind: b.kind,
        id: b.id,
        app_id: b.appId,
        contract_id: b.contractId,
        app: b.app,
        vendor: b.vendor,
        plan: b.plan,
        renewal_date: b.renewalDate,
        notice_days: b.noticeDays,
        notice_date: noticeDate,
        days_to_notice: daysBetween(today, noticeDate),
        days_to_renewal: daysBetween(today, b.renewalDate),
        auto_renew: b.autoRenew,
        yearly_cost: b.yearlyCost,
        seats_paid: b.seatsPaid,
        price_per_seat: b.pricePerSeat,
        used30: b.used30,
        last12: sp ? sp.last12 : null,
        prev12: sp ? sp.prev12 : null,
        owner_id: b.ownerId,
        owner_name: b.ownerId ? (userById.get(b.ownerId) ?? null) : null,
        d_id: d ? d._id : null,
        d_choice: d ? d.choice : null,
        d_seats: d ? d.seats : null,
        d_note: d ? d.note : null,
        d_by: d ? d.decidedBy : null,
        d_by_name: d?.decidedBy ? (userById.get(d.decidedBy) ?? null) : null,
        d_at: d ? d.decidedAt : null,
        d_approval_id: d ? d.approvalId : null,
        d_ap_number: dap ? dap.number : null,
        d_ap_status: dap ? dap.status : null,
        live_id: live ? live._id : null,
        live_number: live ? live.number : null,
        live_status: live ? live.status : null,
        ideas_saving: b.appId ? (ideasSavingByApp.get(b.appId) ?? null) : null,
      };
    })
    .sort((a, b) => a.renewal_date.localeCompare(b.renewal_date) || a.id.localeCompare(b.id));

  return rows.map(toItem);
}

const inWindow = (i: RenewalItem, w: RenewalWindow) => w === 'all' || i.daysToRenewal <= Number(w);
const STATUS_MATCH: Record<RenewalStatusFilter, (i: RenewalItem) => boolean> = {
  needs_decision: (i) => i.status === 'NEEDS_DECISION',
  being_approved: (i) => i.status === 'BEING_APPROVED',
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

const encodeCursor = (date: string, id: string) => Buffer.from(JSON.stringify([date, id])).toString('base64url');
function decodeCursor(cursor: string): { date: string; id: string } {
  try {
    const [date, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown[];
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof id !== 'string') throw new Error();
    return { date, id };
  } catch {
    throw validation({ cursor: 'Invalid cursor' });
  }
}

export interface ListRenewalsQuery {
  window: RenewalWindow;
  status?: RenewalStatusFilter;
  app?: string;
  limit: number;
  cursor?: string;
}

export async function listRenewals(db: TenantDb, q: ListRenewalsQuery) {
  const all = await loadRenewals(db);
  const windowed = all.filter((i) => inWindow(i, q.window));
  const shown = windowed
    .filter((i) => (q.status ? STATUS_MATCH[q.status](i) : true))
    .filter((i) => (q.app ? i.id === q.app || i.appId === q.app : true));

  const after = q.cursor ? decodeCursor(q.cursor) : null;
  const rest = after ? shown.filter((i) => i.renewalDate > after.date || (i.renewalDate === after.date && i.id > after.id)) : shown;
  const page = rest.slice(0, q.limit);
  const last = page[page.length - 1];

  const groups = new Map<string, { month: string; label: string; count: number; yearlyCost: number }>();
  for (const i of shown) {
    const month = i.renewalDate.slice(0, 7);
    const g = groups.get(month) ?? { month, label: monthLabel(month), count: 0, yearlyCost: 0 };
    g.count += 1;
    g.yearlyCost += i.yearlyCost.value;
    groups.set(month, g);
  }
  const sum = (xs: RenewalItem[]) => xs.reduce((n, i) => n + i.yearlyCost.value, 0);
  const in30 = all.filter((i) => i.daysToRenewal <= 30);
  const in90 = all.filter((i) => i.daysToRenewal <= 90);
  const needs = windowed.filter(STATUS_MATCH.needs_decision);

  return {
    items: page,
    nextCursor: rest.length > page.length && last ? encodeCursor(last.renewalDate, last.id) : null,
    total: shown.length,
    groups: [...groups.values()].map((g) => ({ ...g, yearlyCost: moneyOut(g.yearlyCost) })),
    summary: {
      in30: { yearlyCost: moneyOut(sum(in30)), count: in30.length },
      in90: { yearlyCost: moneyOut(sum(in90)), count: in90.length },
      needDecision: { count: needs.length, noticeTomorrow: needs.filter((i) => i.daysToNotice === 1).length },
      savingsAtStake: moneyOut(in90.reduce((n, i) => n + i.ideasSaving, 0)),
      upcoming: all.length,
      counts: {
        all: windowed.length,
        needsDecision: needs.length,
        beingApproved: windowed.filter(STATUS_MATCH.being_approved).length,
      },
    },
    timeline: windowed.map((i) => ({ id: i.id, app: i.app, date: i.renewalDate, status: i.status })),
  };
}

export async function getRenewal(db: TenantDb, id: string): Promise<RenewalItem> {
  const [item] = await loadRenewals(db, id);
  if (!item) throw notFound('Renewal not found');
  return item;
}

export interface DecisionInput {
  choice: RenewalChoice;
  seats?: number;
  note?: string;
}

const mayDecide = (who: Who, item: RenewalItem) =>
  who.role !== 'APP_OWNER' || (item.owner !== null && item.owner.id === who.id);

function ideaFor(item: RenewalItem, input: DecisionInput): {
  action: RecommendationAction; title: string; reason: string; evidence: string[]; saving: number; seats: number | null;
} {
  const when = fullDate(item.renewalDate);
  const evidence = [
    `${item.app} renews on ${when}; the notice date is ${fullDate(item.noticeDate)}.`,
    item.usePct === null ? `It costs ${formatInr(item.yearlyCost.value)} a year.` : `${item.usePct}% of seats were used in the last 30 days.`,
  ];
  if (input.note) evidence.push(`Note: ${input.note}`);
  if (input.choice === 'CANCEL') {
    return {
      action: 'CANCEL',
      title: `Cancel ${item.app} at renewal`,
      evidence,
      saving: item.yearlyCost.value,
      seats: null,
      reason: `Tell ${item.vendor ?? 'the supplier'} by ${dayMonth(item.noticeDate)} that it won't renew.`,
    };
  }
  const seats = input.seats ?? null;
  if (seats !== null && item.kind === 'APP' && seats < item.seatsPaid) {
    const pricePerSeat = item.seatsPaid > 0 ? item.yearlyCost.value / item.seatsPaid : 0;
    return {
      action: 'REDUCE_QUANTITY',
      title: `Renew ${item.app} with ${seats.toLocaleString('en-IN')} seats`,
      evidence,
      seats,
      saving: Math.round((item.seatsPaid - seats) * pricePerSeat),
      reason: `Renew with ${seats.toLocaleString('en-IN')} of ${item.seatsPaid.toLocaleString('en-IN')} seats from ${when}.`,
    };
  }
  return {
    action: 'REVIEW_RENEWAL',
    title: `Renegotiate ${item.app} before ${dayMonth(item.noticeDate)}`,
    evidence,
    seats,
    saving: Math.round(item.yearlyCost.value * RENEGOTIATE_SHARE),
    reason: `Ask ${item.vendor ?? 'the supplier'} for a better price before the notice date.`,
  };
}

export interface DecideResult {
  item: RenewalItem;
  decision: RenewalDecision;
  idea: Recommendation | null;
  outcome: Outcome | null;
}

export async function decide(db: TenantDb, who: Who, id: string, input: DecisionInput): Promise<DecideResult> {
  const item = await getRenewal(db, id);
  if (!mayDecide(who, item)) throw forbidden('You can only decide renewals of apps you own');
  if (item.decision) throw conflict(`${item.app} already has a decision for this renewal`);
  if (item.status === 'BEING_APPROVED' || item.status === 'CHANGING' || item.status === 'CANCELLING') {
    throw conflict(`${item.app} is already being approved`);
  }
  if (input.choice !== 'RENEW' && item.noticePassed) {
    throw unprocessable(`The notice date for ${item.app} has passed, so it renews automatically`, 'NOTICE_PASSED');
  }
  if (input.choice === 'CHANGE') {
    if (input.seats === undefined && item.suggestion.choice === 'RENEW_FEWER') {
      throw validation({ seats: 'Choose how many seats to keep' });
    }
    if (input.seats !== undefined && item.kind === 'APP' && input.seats > item.seatsPaid) {
      throw unprocessable(`${item.app} has ${item.seatsPaid} seats; choose that many or fewer`, 'TOO_MANY_SEATS');
    }
  }
  const target = item.kind === 'APP' ? { appId: item.id } : { contractId: item.id };
  await db.deleteMany(RenewalDecision, { ...target, renewalDate: item.renewalDate });

  if (input.choice === 'RENEW') {
    const decision = await db.create(RenewalDecision, {
      ...target,
      renewalDate: item.renewalDate,
      choice: 'RENEW',
      note: input.note ?? null,
      decidedBy: who.id,
    });
    return { item: await getRenewal(db, id), decision, idea: null, outcome: null };
  }

  const text = ideaFor(item, input);
  const fingerprint = renewalFingerprint(item.id, item.renewalDate);
  const existing = await db.findOne(Recommendation, { fingerprint });
  if (existing && ['IN_APPROVAL', 'APPROVED', 'DONE'].includes(existing.status)) {
    throw conflict(`${item.app} is already being approved`);
  }
  const fields = {
    action: text.action,
    title: text.title,
    reason: text.reason,
    evidence: text.evidence,
    yearlySaving: text.saving,
    ownerUserId: item.owner?.id ?? null,
  };
  let idea: Recommendation;
  if (existing) {
    Object.assign(existing, fields, { status: 'OPEN', dismissedUntil: null, dismissedReason: null });
    await existing.save();
    idea = existing;
  } else {
    idea = await db.create(Recommendation, {
      ...fields,
      appId: item.appId,
      appLabel: item.app,
      rule: RENEWAL_DECISION_RULE,
      confidence: 'HIGH',
      basis: item.usePct,
      fingerprint,
    });
  }
  const [outcome] = await createApprovals(db, who, [idea.id]);
  const decision = await db.create(RenewalDecision, {
    ...target,
    renewalDate: item.renewalDate,
    choice: input.choice,
    seats: text.seats,
    note: input.note ?? null,
    recommendationId: idea.id,
    approvalId: outcome!.approval.id,
    decidedBy: who.id,
  });
  return { item: await getRenewal(db, id), decision, idea, outcome: outcome! };
}

export async function undoDecision(db: TenantDb, who: Who, id: string) {
  const item = await getRenewal(db, id);
  const target = item.kind === 'APP' ? { appId: item.id } : { contractId: item.id };
  const decision = await db.findOne(RenewalDecision, { ...target, renewalDate: item.renewalDate });
  if (!decision) throw notFound('There is no decision to undo');
  if (decision.decidedBy !== who.id) throw forbidden('Only the person who decided can undo it');
  if (Date.now() - new Date(decision.decidedAt).getTime() > UNDO_MINUTES * 60_000) {
    throw conflict('It is too late to undo this decision');
  }
  const approvalId = decision.approvalId;
  let removed = 0;
  if (approvalId) {
    const out = await takeBackApprovals(db, who, [approvalId], (rec) => rec.fingerprint === renewalFingerprint(item.id, item.renewalDate));
    removed = out.removed;
  }
  await db.deleteOne(RenewalDecision, { _id: decision.id });
  return { item: await getRenewal(db, id), choice: decision.choice, removed };
}
