import { env } from '@/lib/env';
import { session } from '@/lib/session';
import { api } from './api';
import { toSubscription, type RawSubscription, type Subscription } from './subscriptions';

export type SeatStatus = 'active' | 'one-app' | 'rarely' | 'not-used' | 'moved' | 'left';
export type SeatFilter = 'everyone' | 'one-app' | 'rarely' | 'not-used' | 'moved' | 'left';
export type ApprovalState = 'NONE' | 'PENDING';

export interface SubscriptionDetail extends Subscription {
  /** The "In short" sentence, without the leading "you pay for". */
  summary: string;
  /** Seats in use we aim for, 0 to 1. */
  utilisationTarget: number;
  /** What one seat costs a year under the contract. */
  pricePerSeat: number;
  paidSoFar: { amount: number; invoices: number; since: string };
  saving: { amount: number; changes: number };
  /** Days until the renewal date. Negative once it has passed. */
  renewsInDays: number | null;
  suggestion: {
    title: string;
    evidence: string[];
    approval: ApprovalState;
  } | null;
}

export interface UsageMonth {
  /** e.g. 2026-07 */
  month: string;
  label: string;
  active: number;
}
export interface UsageResponse {
  months: UsageMonth[];
  seatsPaid: number;
}

export interface Seat {
  id: string;
  personId: string;
  person: string;
  /** e.g. "Design" or "Finance (was Design)" */
  team: string;
  /** Days since they last used the app; null means never. */
  lastUsedDaysAgo: number | null;
  usedDaysIn90: number;
  appsUsed: string[];
  status: SeatStatus;
  /** ISO date, only for people who left the company. */
  leftOn: string | null;
}
export interface SeatsResponse {
  items: Seat[];
  total: number;
  /** People without a seat, offered when reassigning. */
  candidates: { id: string; name: string; team: string }[];
}

export interface Contract {
  id: string;
  startDate: string;
  endDate: string;
  /** Last day to change or cancel before it renews. */
  noticeDate: string;
  /** Days from today to the notice date; negative once it has passed. */
  noticeDaysLeft: number;
  autoRenew: boolean;
  renewalTermMonths: number;
  pricePerSeat: number;
  purchaseOrder: string | null;
  documentUrl: string | null;
  vendorName: string;
}

export interface ActivityItem {
  id: string;
  at: string;
  text: string;
  by: string;
}

// ---------------------------------------------------------------- the real API

interface RawDetail {
  subscription: RawSubscription;
  spend: { total: number; invoices: number; since: string | null };
  ideas: {
    count: number;
    amount: number;
    top: { id: string; title: string; evidence: string[]; status: 'OPEN' | 'IN_APPROVAL' } | null;
  };
  contract: {
    id: string;
    reference: string | null;
    vendor: string | null;
    startDate: string;
    endDate: string;
    autoRenew: boolean;
  } | null;
  activity: {
    id: string;
    at: string;
    summary: string;
    by: { id: string; name: string | null } | null;
  }[];
}
interface RawSeat {
  seatId: string;
  personId: string;
  name: string;
  team: string | null;
  lastUsedAt: string | null;
  status: 'active' | 'idle' | 'left';
  leftAt: string | null;
}

const DAY = 24 * 3600 * 1000;
const today = () => new Date().toISOString().slice(0, 10);
const daysFromToday = (iso: string) => Math.round((Date.parse(iso) - Date.parse(today())) / DAY);
const addDays = (iso: string, n: number) =>
  new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);

// The page asks for the app, its contract and its activity separately; one request answers all three.
let cached: { key: string; at: number; value: Promise<RawDetail> } | null = null;
const forget = () => {
  cached = null;
};
function loadDetail(id: string, fresh = false): Promise<RawDetail> {
  const key = `${session.getCompanyId() ?? ''}:${id}`;
  if (!fresh && cached && cached.key === key && Date.now() - cached.at < 5_000) return cached.value;
  const value = api<RawDetail>(`/subscriptions/${id}`);
  cached = { key, at: Date.now(), value };
  value.catch(forget);
  return value;
}

const toDetail = (d: RawDetail, approval: ApprovalState): SubscriptionDetail => {
  const base = toSubscription(d.subscription);
  const first = base.name.split(' ')[0] ?? base.name;
  const top = d.ideas.top;
  return {
    ...base,
    summary: `you pay for ${base.seatsPaid.toLocaleString('en-IN')} seats, and ${base.seatsUsed.toLocaleString('en-IN')} people opened ${first} in the last 30 days.`,
    utilisationTarget: 0.8,
    pricePerSeat: Math.round(base.yearlyCost / Math.max(base.seatsPaid, 1)),
    paidSoFar: {
      amount: d.spend.total,
      invoices: d.spend.invoices,
      since: d.spend.since
        ? new Date(`${d.spend.since.slice(0, 10)}T00:00:00Z`).toLocaleString('en-GB', {
            month: 'long',
            timeZone: 'UTC',
          })
        : '',
    },
    saving: { amount: d.ideas.amount, changes: d.ideas.count },
    renewsInDays: base.renewsOn ? daysFromToday(base.renewsOn) : null,
    suggestion: top
      ? {
          title: top.title,
          evidence: top.evidence,
          approval: top.status === 'IN_APPROVAL' ? 'PENDING' : approval,
        }
      : null,
  };
};

const toSeat = (s: RawSeat): Seat => ({
  id: s.seatId,
  personId: s.personId,
  person: s.name,
  team: s.team ?? '',
  lastUsedDaysAgo: s.lastUsedAt
    ? Math.max(Math.floor((Date.now() - Date.parse(s.lastUsedAt)) / DAY), 0)
    : null,
  usedDaysIn90: 0,
  appsUsed: [],
  // the server knows active, idle and left; idle is "rarely used" once there is some use, "not used" when there is none
  status: s.status === 'idle' ? (s.lastUsedAt ? 'rarely' : 'not-used') : s.status,
  leftOn: s.leftAt,
});

async function seatsFromApi(id: string, filter: SeatFilter): Promise<SeatsResponse> {
  // "Uses one app" and "Moved team" need data the server does not keep yet
  if (filter === 'one-app' || filter === 'moved') {
    const first = await api<{ candidates: SeatsResponse['candidates'] }>(
      `/subscriptions/${id}/seats?limit=1`,
    );
    return { items: [], total: 0, candidates: first.candidates };
  }
  const status =
    filter === 'left' ? 'left' : filter === 'rarely' || filter === 'not-used' ? 'idle' : undefined;
  const items: Seat[] = [];
  let candidates: SeatsResponse['candidates'] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 10; i += 1) {
    const qs = new URLSearchParams({ limit: '100' });
    if (status) qs.set('status', status);
    if (cursor) qs.set('cursor', cursor);
    const page: {
      items: RawSeat[];
      nextCursor: string | null;
      candidates: SeatsResponse['candidates'];
    } = await api(`/subscriptions/${id}/seats?${qs.toString()}`);
    if (i === 0) candidates = page.candidates;
    items.push(...page.items.map(toSeat));
    cursor = page.nextCursor;
    if (!cursor) break;
  }
  const shown = items.filter((s) =>
    filter === 'rarely' || filter === 'not-used' ? s.status === filter : true,
  );
  return { items: shown, total: shown.length, candidates };
}

// ---------------------------------------------------------------- what the screen calls

export const getSubscription = async (id: string): Promise<SubscriptionDetail> =>
  env.enableMsw
    ? api<SubscriptionDetail>(`/subscriptions/${id}`)
    : toDetail(await loadDetail(id), 'NONE');

export const getUsage = async (id: string, months = 12): Promise<UsageResponse> => {
  if (env.enableMsw) return api<UsageResponse>(`/subscriptions/${id}/usage?months=${months}`);
  const raw = await api<{ items: { month: string; activeUsers: number }[]; seatsPaid: number }>(
    `/subscriptions/${id}/usage?months=${months}`,
  );
  return {
    seatsPaid: raw.seatsPaid,
    months: raw.items.map((m) => ({
      month: m.month,
      label: new Date(`${m.month}-01T00:00:00Z`).toLocaleString('en-GB', {
        month: 'short',
        timeZone: 'UTC',
      }),
      active: m.activeUsers,
    })),
  };
};

export const getSeats = (id: string, filter: SeatFilter): Promise<SeatsResponse> =>
  env.enableMsw
    ? api<SeatsResponse>(
        `/subscriptions/${id}/seats${filter === 'everyone' ? '' : `?filter=${filter}`}`,
      )
    : seatsFromApi(id, filter);

export const getContracts = async (subscriptionId: string): Promise<{ items: Contract[] }> => {
  if (env.enableMsw)
    return api<{ items: Contract[] }>(`/contracts?subscriptionId=${subscriptionId}`);
  const d = await loadDetail(subscriptionId);
  const c = d.contract;
  if (!c) return { items: [] };
  // The server does not keep a notice period yet: 30 days before the end is assumed
  const noticeDate = addDays(c.endDate, -30);
  return {
    items: [
      {
        id: c.id,
        startDate: c.startDate,
        endDate: c.endDate,
        noticeDate,
        noticeDaysLeft: daysFromToday(noticeDate),
        autoRenew: c.autoRenew,
        renewalTermMonths: 12,
        pricePerSeat: Math.round(d.subscription.yearlyCost / Math.max(d.subscription.seatsPaid, 1)),
        purchaseOrder: c.reference,
        documentUrl: null,
        vendorName: c.vendor ?? '',
      },
    ],
  };
};

export const getActivity = async (id: string): Promise<{ items: ActivityItem[] }> => {
  if (env.enableMsw) return api<{ items: ActivityItem[] }>(`/subscriptions/${id}/activity`);
  const d = await loadDetail(id);
  return {
    items: d.activity.map((a) => ({
      id: a.id,
      at: a.at.slice(0, 10),
      text: a.summary,
      by: a.by?.name ?? 'SpendWise',
    })),
  };
};

export const reassignSeat = async (id: string, seatId: string, personId: string): Promise<Seat> => {
  if (env.enableMsw) {
    return api<Seat>(`/subscriptions/${id}/seats/${seatId}`, {
      method: 'PATCH',
      body: { personId },
    });
  }
  const seat = await api<RawSeat>(`/subscriptions/${id}/seats/${seatId}`, {
    method: 'PATCH',
    body: { personId },
  });
  forget();
  return toSeat(seat);
};

/** Sends the app's biggest open idea for approval; the Approvals screen takes it from there. */
export const sendForApproval = async (id: string): Promise<{ approval: ApprovalState }> => {
  if (env.enableMsw) {
    return api<{ approval: ApprovalState }>(`/subscriptions/${id}/suggestion/send`, {
      method: 'POST',
    });
  }
  const top = (await loadDetail(id, true)).ideas.top;
  if (!top) throw new Error('There is no idea to send for this app.');
  await api('/approvals', { method: 'POST', body: { recommendationIds: [top.id] } });
  forget();
  return { approval: 'PENDING' };
};

export const withdrawApproval = async (id: string): Promise<{ approval: ApprovalState }> => {
  if (env.enableMsw) {
    return api<{ approval: ApprovalState }>(`/subscriptions/${id}/suggestion/withdraw`, {
      method: 'POST',
    });
  }
  const out = await api<{ approval: ApprovalState }>(`/subscriptions/${id}/suggestion/withdraw`, {
    method: 'POST',
  });
  forget();
  return out;
};

/** What the header can change. The server takes a department by id and a status by its stored word. */
export interface SubscriptionPatch {
  ownerUserId?: string | null;
  departmentId?: string | null;
  /** YYYY-MM-DD */
  renewalDate?: string | null;
  status?: 'ACTIVE' | 'CANCELLING' | 'CANCELLED';
}

export const updateSubscription = async (id: string, patch: SubscriptionPatch): Promise<void> => {
  await api<unknown>(`/subscriptions/${id}`, { method: 'PATCH', body: patch });
  forget();
};
