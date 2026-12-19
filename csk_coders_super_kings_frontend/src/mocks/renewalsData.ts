import type {
  DecisionInput,
  DecisionResult,
  RenewalChoice,
  RenewalItem,
  RenewalStatus,
  RenewalStatusFilter,
  RenewalWindow,
  RenewalsResponse,
  Suggestion,
  UndoDecisionResult,
} from '@/api/renewals';
import type { Idea } from '@/api/recommendations';
import { formatDate, formatDayMonth } from '@/lib/formatDate';
import { formatINR } from '@/lib/formatINR';
import { createFromIdeas, removeApprovals } from './approvalsData';
import { addIdeas, removeIdeas } from './recommendationsData';
import { MOCK_TODAY } from './subscriptionsData';

/*
 * Renewals for the mock API, with the backend's rules (notice date, suggestion, status) in one place.
 * Acme is the design board (3 Dec 2026): six renewals in December and January, then five more in Feb-Mar.
 */

interface Row {
  id: string;
  app: string;
  vendor: string;
  plan: string;
  renewalDate: string;
  noticeDays: number;
  yearlyCost: number;
  seatsPaid: number;
  seatsUsed: number;
  priceChangePct: number | null;
  owner: { id: string; name: string } | null;
  /** The approval this renewal waits on (APR-…), from a decision or another idea about the app. */
  approvalRef: string | null;
  decision: RenewalItem['decision'];
  /** Ideas made by a decision here (removed again by Undo). */
  madeIdeaId: string | null;
  decidedAtMs: number | null;
  ideasSaving: number;
}

const DAY = 86_400_000;
const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const addDays = (iso: string, n: number) => new Date(utc(iso) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / DAY);
const money = (value: number) => ({ value, formatted: formatINR(value) });

const ARUN = { id: 'u_arun', name: 'Arun K.' };
const MEERA = { id: 'u_multi', name: 'Meera S.' }; // the "multi" demo account, so App owner views can be tried
const KAVYA = { id: 'u_kavya_l', name: 'Kavya L.' };
const PRIYA = { id: 'u_priya_n', name: 'Priya N.' };
const VIKRAM = { id: 'u_vikram', name: 'Vikram R.' };

const row = (
  r: Omit<
    Row,
    'approvalRef' | 'decision' | 'madeIdeaId' | 'decidedAtMs' | 'ideasSaving' | 'priceChangePct'
  > &
    Partial<Row>,
): Row => ({
  approvalRef: null,
  decision: null,
  madeIdeaId: null,
  decidedAtMs: null,
  ideasSaving: 0,
  priceChangePct: null,
  ...r,
});

function acmeSeed(): Row[] {
  return [
    row({
      id: 'r_zoom',
      app: 'Zoom Business',
      vendor: 'Zoom',
      plan: 'Business',
      renewalDate: '2026-12-07',
      noticeDays: 7,
      yearlyCost: 640_000,
      seatsPaid: 250,
      seatsUsed: 103,
      owner: ARUN,
      approvalRef: 'APR-1042',
      ideasSaving: 590_000,
    }),
    row({
      id: 'r_adobe',
      app: 'Adobe Creative Cloud',
      vendor: 'Adobe',
      plan: 'All Apps',
      renewalDate: '2026-12-14',
      noticeDays: 30,
      yearlyCost: 1_180_000,
      seatsPaid: 60,
      seatsUsed: 38,
      owner: MEERA,
      approvalRef: 'APR-1037',
      ideasSaving: 360_000,
    }),
    row({
      id: 'r_slack',
      app: 'Slack Business+',
      vendor: 'Slack',
      plan: 'Business+',
      renewalDate: '2026-12-22',
      noticeDays: 15,
      yearlyCost: 270_000,
      seatsPaid: 100,
      seatsUsed: 92,
      owner: ARUN,
      decision: {
        id: 'd_slack',
        choice: 'RENEW',
        seats: null,
        note: 'Everyone uses it; the price is the same as last year.',
        decidedBy: ARUN,
        decidedAt: '2026-12-01T10:30:00.000Z',
      },
    }),
    row({
      id: 'r_docusign',
      app: 'DocuSign Business',
      vendor: 'DocuSign',
      plan: 'Business Pro',
      renewalDate: '2027-01-03',
      noticeDays: 30,
      yearlyCost: 270_000,
      seatsPaid: 60,
      seatsUsed: 22,
      owner: KAVYA,
      ideasSaving: 160_000,
    }),
    row({
      id: 'r_salesforce',
      app: 'Salesforce Sales Cloud',
      vendor: 'Salesforce',
      plan: 'Enterprise',
      renewalDate: '2027-01-14',
      noticeDays: 30,
      yearlyCost: 4_200_000,
      seatsPaid: 310,
      seatsUsed: 273,
      priceChangePct: 9,
      owner: PRIYA,
      ideasSaving: 380_000,
    }),
    row({
      id: 'r_miro',
      app: 'Miro Business',
      vendor: 'Miro',
      plan: 'Business',
      renewalDate: '2027-01-19',
      noticeDays: 30,
      yearlyCost: 310_000,
      seatsPaid: 120,
      seatsUsed: 35,
      owner: MEERA,
      approvalRef: 'APR-1031',
      ideasSaving: 310_000,
    }),
    row({
      id: 'r_figma',
      app: 'Figma Organization',
      vendor: 'Figma',
      plan: 'Organization',
      renewalDate: '2027-02-08',
      noticeDays: 30,
      yearlyCost: 920_000,
      seatsPaid: 85,
      seatsUsed: 79,
      owner: MEERA,
    }),
    row({
      id: 'r_jira',
      app: 'Jira',
      vendor: 'Atlassian',
      plan: 'Standard',
      renewalDate: '2027-02-15',
      noticeDays: 30,
      yearlyCost: 1_330_000,
      seatsPaid: 300,
      seatsUsed: 240,
      owner: VIKRAM,
    }),
    row({
      id: 'r_hubspot',
      app: 'HubSpot',
      vendor: 'HubSpot',
      plan: 'Professional',
      renewalDate: '2027-02-22',
      noticeDays: 30,
      yearlyCost: 780_000,
      seatsPaid: 50,
      seatsUsed: 31,
      owner: PRIYA,
    }),
    row({
      id: 'r_asana',
      app: 'Asana',
      vendor: 'Asana',
      plan: 'Business',
      renewalDate: '2027-02-26',
      noticeDays: 30,
      yearlyCost: 210_000,
      seatsPaid: 120,
      seatsUsed: 50,
      owner: VIKRAM,
    }),
    row({
      id: 'r_okta',
      app: 'Okta',
      vendor: 'Okta',
      plan: 'Workforce',
      renewalDate: '2027-03-01',
      noticeDays: 30,
      yearlyCost: 650_000,
      seatsPaid: 600,
      seatsUsed: 570,
      owner: KAVYA,
    }),
    row({
      id: 'r_m365',
      app: 'Microsoft 365 E3',
      vendor: 'Microsoft',
      plan: 'E3',
      renewalDate: '2027-03-30',
      noticeDays: 60,
      yearlyCost: 6_400_000,
      seatsPaid: 1650,
      seatsUsed: 1624,
      owner: null,
    }),
  ];
}

function novaSeed(): Row[] {
  return [
    row({
      id: 'r_nova_shopify',
      app: 'Shopify Plus',
      vendor: 'Shopify',
      plan: 'Plus',
      renewalDate: addDays(MOCK_TODAY, 20),
      noticeDays: 30,
      yearlyCost: 640_000,
      seatsPaid: 40,
      seatsUsed: 36,
      owner: null,
    }),
    row({
      id: 'r_nova_zendesk',
      app: 'Zendesk Suite',
      vendor: 'Zendesk',
      plan: 'Growth',
      renewalDate: addDays(MOCK_TODAY, 35),
      noticeDays: 30,
      yearlyCost: 420_000,
      seatsPaid: 60,
      seatsUsed: 30,
      owner: null,
    }),
    row({
      id: 'r_nova_slack',
      app: 'Slack Pro',
      vendor: 'Slack',
      plan: 'Pro',
      renewalDate: addDays(MOCK_TODAY, 75),
      noticeDays: 30,
      yearlyCost: 180_000,
      seatsPaid: 300,
      seatsUsed: 280,
      owner: null,
    }),
  ];
}

/** Acme's "Renewing in" and "Savings at stake" tiles are the board's, word for word. */
const ACME_BOARD_TILES = {
  in30: { yearlyCost: { value: 6_290_000, formatted: '₹62.9 L' }, count: 4 },
  in90: { yearlyCost: { value: 10_600_000, formatted: '₹1.06 Cr' }, count: 11 },
  savingsAtStake: { value: 1_790_000, formatted: '₹17.9 L' },
};

const stores = new Map<string, Row[]>();
let ideaSeq = 1;

function storeFor(companyId: string | null): Row[] {
  const key = companyId ?? 'none';
  if (!stores.has(key))
    stores.set(key, key === 'c_acme' ? acmeSeed() : key === 'c_nova' ? novaSeed() : []);
  return stores.get(key)!;
}

export function resetRenewalsMock() {
  stores.clear();
  ideaSeq = 1;
}

/** For tests: change a row directly (e.g. take Zoom's approval away to show a past notice date). */
export function patchRenewalMock(companyId: string, id: string, patch: Partial<Row>) {
  const r = storeFor(companyId).find((x) => x.id === id);
  if (r) Object.assign(r, patch);
}

// ---------------------------------------------------------------- the rules (as the backend)

const LABEL: Record<Suggestion, string> = {
  RENEW: 'Renew as is',
  RENEW_FEWER: 'Renew with fewer seats',
  RENEGOTIATE: 'Renegotiate the price',
  CANCEL: 'Cancel',
};

function suggestionOf(r: Row, usePct: number): RenewalItem['suggestion'] {
  if (usePct < 35) {
    return {
      choice: 'CANCEL',
      label: LABEL.CANCEL,
      reason: `Only ${usePct}% of seats were used in the last 30 days.`,
      seats: null,
      yearlySaving: money(r.yearlyCost),
    };
  }
  if (usePct < 70) {
    const seats = Math.ceil(r.seatsUsed * 1.1);
    if (seats < r.seatsPaid) {
      return {
        choice: 'RENEW_FEWER',
        label: LABEL.RENEW_FEWER,
        reason: `${r.seatsUsed} of ${r.seatsPaid} seats were used in the last 30 days. Keep ${seats}, leaving room to grow.`,
        seats,
        yearlySaving: money(Math.round((r.seatsPaid - seats) * (r.yearlyCost / r.seatsPaid))),
      };
    }
  }
  if ((r.priceChangePct ?? 0) >= 5 || r.yearlyCost >= 2_000_000) {
    return {
      choice: 'RENEGOTIATE',
      label: LABEL.RENEGOTIATE,
      reason:
        (r.priceChangePct ?? 0) >= 5
          ? `The price went up ${r.priceChangePct}% on last year. Ask for last year's price.`
          : `At ${formatINR(r.yearlyCost)} a year, a 5% discount is worth asking for.`,
      seats: null,
      yearlySaving: money(Math.round(r.yearlyCost * 0.05)),
    };
  }
  return {
    choice: 'RENEW',
    label: LABEL.RENEW,
    reason: `${usePct}% of seats are used. It's worth keeping as is.`,
    seats: null,
    yearlySaving: money(0),
  };
}

function toItem(r: Row): RenewalItem {
  const noticeDate = addDays(r.renewalDate, -r.noticeDays);
  const daysToNotice = daysBetween(MOCK_TODAY, noticeDate);
  const noticePassed = daysToNotice < 0;
  const usePct =
    r.seatsPaid > 0 ? Math.round((Math.min(r.seatsUsed, r.seatsPaid) / r.seatsPaid) * 100) : 0;
  let status: RenewalStatus;
  if (r.decision?.choice === 'RENEW') status = 'RENEWING_AS_IS';
  else if (r.approvalRef) status = 'BEING_APPROVED';
  else if (noticePassed) status = 'AUTO_RENEWS';
  else if (daysToNotice <= 30) status = 'NEEDS_DECISION';
  else status = 'UPCOMING';
  const statusLabel: Record<RenewalStatus, string> = {
    RENEWING_AS_IS: 'Renewing as is',
    BEING_APPROVED: 'Being approved',
    CHANGING: 'Approved: fewer seats',
    CANCELLING: 'Approved: cancel',
    AUTO_RENEWS: 'Notice date passed: renews automatically',
    NEEDS_DECISION: 'Needs a decision',
    UPCOMING: `Decide by ${formatDayMonth(noticeDate)}`,
  };
  return {
    id: r.id,
    kind: 'APP',
    appId: r.id,
    app: r.app,
    vendor: r.vendor,
    plan: r.plan,
    renewalDate: r.renewalDate,
    noticeDays: r.noticeDays,
    noticeDate,
    daysToNotice,
    daysToRenewal: daysBetween(MOCK_TODAY, r.renewalDate),
    noticePassed,
    autoRenew: true,
    yearlyCost: money(r.yearlyCost),
    seatsPaid: r.seatsPaid,
    seatsUsed: r.seatsUsed,
    usePct,
    priceChangePct: r.priceChangePct,
    suggestion: suggestionOf(r, usePct),
    owner: r.owner,
    status,
    statusLabel: statusLabel[status],
    approval: r.approvalRef
      ? { id: r.approvalRef, ref: r.approvalRef, status: 'IN_APPROVAL' }
      : null,
    decision: r.decision,
    ideasSaving: r.ideasSaving,
  };
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function listRenewalsMock(
  companyId: string | null,
  q: { window: RenewalWindow; status?: RenewalStatusFilter },
  limit: number,
  cursor: string | null,
): RenewalsResponse {
  const all = storeFor(companyId)
    .map(toItem)
    .filter((i) => i.daysToRenewal >= 0)
    .sort((a, b) =>
      a.renewalDate === b.renewalDate
        ? a.id.localeCompare(b.id)
        : a.renewalDate < b.renewalDate
          ? -1
          : 1,
    );
  const windowed = all.filter((i) => q.window === 'all' || i.daysToRenewal <= Number(q.window));
  const needs = windowed.filter((i) => i.status === 'NEEDS_DECISION');
  const approving = windowed.filter((i) => i.status === 'BEING_APPROVED');
  const shown =
    q.status === 'needs_decision' ? needs : q.status === 'being_approved' ? approving : windowed;
  const offset = cursor ? Number(cursor.slice(2)) : 0;
  const page = shown.slice(offset, offset + limit);

  const groups = new Map<
    string,
    { month: string; label: string; count: number; yearlyCost: number }
  >();
  for (const i of shown) {
    const month = i.renewalDate.slice(0, 7);
    const g = groups.get(month) ?? {
      month,
      label: `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`,
      count: 0,
      yearlyCost: 0,
    };
    g.count += 1;
    g.yearlyCost += i.yearlyCost.value;
    groups.set(month, g);
  }
  const sum = (xs: RenewalItem[]) => xs.reduce((n, i) => n + i.yearlyCost.value, 0);
  const in30 = all.filter((i) => i.daysToRenewal <= 30);
  const in90 = all.filter((i) => i.daysToRenewal <= 90);
  const board = companyId === 'c_acme' ? ACME_BOARD_TILES : null;

  return {
    items: page,
    nextCursor: offset + limit < shown.length ? `o:${offset + limit}` : null,
    total: shown.length,
    groups: [...groups.values()].map((g) => ({ ...g, yearlyCost: money(g.yearlyCost) })),
    summary: {
      in30: board?.in30 ?? { yearlyCost: money(sum(in30)), count: in30.length },
      in90: board?.in90 ?? { yearlyCost: money(sum(in90)), count: in90.length },
      needDecision: {
        count: needs.length,
        noticeTomorrow: needs.filter((i) => i.daysToNotice === 1).length,
      },
      savingsAtStake: board?.savingsAtStake ?? money(in90.reduce((n, i) => n + i.ideasSaving, 0)),
      upcoming: all.length,
      counts: {
        all: windowed.length,
        needsDecision: needs.length,
        beingApproved: approving.length,
      },
    },
    timeline: windowed.map((i) => ({
      id: i.id,
      app: i.app,
      date: i.renewalDate,
      status: i.status,
    })),
  };
}

export const getRenewalMock = (companyId: string | null, id: string) => {
  const r = storeFor(companyId).find((x) => x.id === id);
  return r ? toItem(r) : null;
};

export type MockOutcome<T> =
  | { ok: true; result: T }
  | { ok: false; status: number; code: string; message: string; fields?: Record<string, string> };

/** POST /api/renewals/:id/decision */
export function decideRenewalMock(
  companyId: string | null,
  id: string,
  input: DecisionInput,
  who: { id: string; name: string; role: string | null },
): MockOutcome<DecisionResult> {
  const r = storeFor(companyId).find((x) => x.id === id);
  if (!r) return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Renewal not found' };
  const item = toItem(r);
  if (who.role === 'VIEWER')
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      message: 'You don’t have access to do that',
    };
  if (who.role === 'APP_OWNER' && item.owner?.id !== who.id) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      message: 'You can only decide renewals of apps you own',
    };
  }
  if (item.decision)
    return {
      ok: false,
      status: 409,
      code: 'CONFLICT',
      message: `${item.app} already has a decision for this renewal`,
    };
  if (item.status === 'BEING_APPROVED')
    return {
      ok: false,
      status: 409,
      code: 'CONFLICT',
      message: `${item.app} is already being approved`,
    };
  if (input.choice !== 'RENEW' && item.noticePassed) {
    return {
      ok: false,
      status: 422,
      code: 'NOTICE_PASSED',
      message: `The notice date for ${item.app} has passed, so it renews automatically`,
    };
  }
  if (input.choice === 'CHANGE') {
    if (input.seats === undefined && item.suggestion.choice === 'RENEW_FEWER') {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        fields: { seats: 'Choose how many seats to keep' },
      };
    }
    if (input.seats !== undefined && input.seats > r.seatsPaid) {
      return {
        ok: false,
        status: 422,
        code: 'TOO_MANY_SEATS',
        message: `${item.app} has ${r.seatsPaid} seats; choose that many or fewer`,
      };
    }
  }
  const decidedBy = { id: who.id, name: who.name };
  const decidedAt = new Date().toISOString();

  if (input.choice === 'RENEW') {
    r.decision = {
      id: `d_${r.id}`,
      choice: 'RENEW',
      seats: null,
      note: input.note ?? null,
      decidedBy,
      decidedAt,
    };
    r.decidedAtMs = Date.now();
    const out = toItem(r);
    return {
      ok: true,
      result: { decision: { ...r.decision }, idea: null, approval: null, item: out },
    };
  }

  const fewer = input.choice === 'CHANGE' && input.seats !== undefined && input.seats < r.seatsPaid;
  const saving =
    input.choice === 'CANCEL'
      ? r.yearlyCost
      : fewer
        ? Math.round((r.seatsPaid - input.seats!) * (r.yearlyCost / r.seatsPaid))
        : Math.round(r.yearlyCost * 0.05);
  const title =
    input.choice === 'CANCEL'
      ? `Cancel ${r.app} at renewal`
      : fewer
        ? `Renew ${r.app} with ${input.seats!.toLocaleString('en-IN')} seats`
        : `Renegotiate ${r.app} before ${formatDayMonth(item.noticeDate)}`;
  const idea: Idea = {
    id: `idea_r${ideaSeq++}`,
    type: input.choice === 'CANCEL' ? 'cancel' : fewer ? 'reduce-quantity' : 'review-renewal',
    app: r.app,
    owner: r.owner,
    confidence: 'High',
    title,
    reason: `Decided on Renewals. ${r.app} renews on ${formatDate(r.renewalDate)}.`,
    evidence: [`${item.usePct}% of seats were used in the last 30 days.`],
    saving,
    rule: null,
  };
  addIdeas(companyId, [idea], 'sent');
  const [ref] = createFromIdeas(companyId, [idea]);
  r.approvalRef = ref!;
  r.madeIdeaId = idea.id;
  r.decidedAtMs = Date.now();
  const choice: RenewalChoice = input.choice;
  r.decision = {
    id: `d_${r.id}`,
    choice,
    seats: fewer ? input.seats! : null,
    note: input.note ?? null,
    decidedBy,
    decidedAt,
  };
  return {
    ok: true,
    result: {
      decision: { ...r.decision },
      idea: {
        id: idea.id,
        action: input.choice === 'CANCEL' ? 'CANCEL' : fewer ? 'REDUCE_QUANTITY' : 'REVIEW_RENEWAL',
        title,
        yearlySaving: money(saving),
      },
      approval: { id: ref!, ref: ref! },
      item: toItem(r),
    },
  };
}

/** POST /api/renewals/:id/decision/undo */
export function undoRenewalMock(
  companyId: string | null,
  id: string,
  whoId: string,
): MockOutcome<UndoDecisionResult> {
  const r = storeFor(companyId).find((x) => x.id === id);
  if (!r) return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Renewal not found' };
  if (!r.decision)
    return { ok: false, status: 404, code: 'NOT_FOUND', message: 'There is no decision to undo' };
  if (r.decision.decidedBy?.id !== whoId)
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      message: 'Only the person who decided can undo it',
    };
  if (r.decidedAtMs === null || Date.now() - r.decidedAtMs > 10 * 60_000) {
    return {
      ok: false,
      status: 409,
      code: 'CONFLICT',
      message: 'It is too late to undo this decision',
    };
  }
  const choice = r.decision.choice;
  let removed = 0;
  if (choice !== 'RENEW' && r.approvalRef) {
    removeApprovals(companyId, [r.approvalRef]);
    if (r.madeIdeaId) removeIdeas(companyId, [r.madeIdeaId]);
    removed = 1;
    r.approvalRef = null;
    r.madeIdeaId = null;
  }
  r.decision = null;
  r.decidedAtMs = null;
  return { ok: true, result: { item: toItem(r), choice, removed } };
}

// ---------------------------------------------------------------- calendar files (as the backend)

const escapeText = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line: string): string {
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = new TextEncoder().encode(ch).length;
    if (bytes + size > (out.length === 0 ? 75 : 74)) {
      out.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join('\r\n ');
}
const basic = (iso: string) => iso.replace(/-/g, '');

export function icsMock(items: RenewalItem[], slug: string): string {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SpendWise AI//Renewals//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  for (const i of items) {
    const link = `${globalThis.location?.origin ?? ''}/m/${slug}/renewals?app=${i.id}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:renewal-${i.id}-${i.renewalDate}@spendwise.ai`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${basic(i.noticeDate)}`,
      `DTEND;VALUE=DATE:${basic(addDays(i.noticeDate, 1))}`,
      `SUMMARY:${escapeText(`Notice date: ${i.app} renews ${formatDate(i.renewalDate)}`)}`,
      `DESCRIPTION:${escapeText(`${i.app} renews on ${formatDate(i.renewalDate)} and costs ${i.yearlyCost.formatted} a year.\nToday is the last day to change or cancel it.\nSuggested: ${i.suggestion.label}. ${i.suggestion.reason}\nDecide in SpendWise: ${link}`)}`,
      `URL:${link}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:-P2D',
      `DESCRIPTION:${escapeText(`${i.app}: notice date in 2 days`)}`,
      'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

export const allRenewalsMock = (companyId: string | null) => storeFor(companyId).map(toItem);
