import { downloadFile, parseCsv } from '@/lib/csv';
import { env } from '@/lib/env';
import { api, apiText } from './api';

export type Attention = 'good' | 'low' | 'overlap' | 'decide';
export type SubscriptionStatus = 'active' | 'cancelling' | 'cancelled';
export type BillingCycle = 'monthly' | 'yearly';

/** The chips above the table. */
export type SubscriptionFilter =
  'all' | 'needs-look' | 'renewing-soon' | 'overlapping' | 'cancelled';
/** The columns the server can sort by. */
export type SubscriptionSort = 'name' | 'cost' | 'renews';

export interface Subscription {
  id: string;
  name: string;
  category: string;
  vendor: string;
  plan: string;
  department: string;
  owner: { id: string; name: string } | null;
  seatsUsed: number;
  seatsPaid: number;
  /** Rupees a year. */
  yearlyCost: number;
  /** ISO date, e.g. 2027-01-14. */
  renewsOn: string | null;
  status: SubscriptionStatus;
  attention: { kind: Attention; note: string };
}

export interface SubscriptionQuery {
  search?: string;
  filter?: SubscriptionFilter;
  /** A department name (the server takes a name or an id). */
  dept?: string;
  /** A company user's id. */
  owner?: string;
  /** "cost" is ascending, "-cost" descending. Left out, the server's order (biggest cost first) applies. */
  sort?: SubscriptionSort | `-${SubscriptionSort}`;
}

/** What GET /subscriptions sends. Counts are for the whole company, whatever the filters. */
export interface SubscriptionCounts {
  all: number;
  renew60: number;
  lowUse: number;
  notApproved: number;
  cancelled: number;
  /** The board's chip names for the same numbers (needsLook counts every app that needs attention). */
  needsLook: number;
  renewingSoon: number;
  overlapping: number;
}

export interface SubscriptionsPage {
  items: Subscription[];
  nextCursor: string | null;
  counts: SubscriptionCounts;
}

export interface SubscriptionOptions {
  departments: string[];
  owners: { id: string; name: string }[];
  billingCycles: BillingCycle[];
}

export interface NewSubscription {
  name: string;
  vendor: string;
  plan: string;
  seatsPaid: number;
  /** What is paid each billing cycle, in rupees. */
  price: number;
  billingCycle: BillingCycle;
  renewsOn: string;
  ownerId: string;
  department: string;
  /** Name of the uploaded contract file, if any. */
  contractFileName?: string;
}

// ---------------------------------------------------------------- the real API: cursor paging, objects for people

type Named = { id: string; name: string | null } | string | null | undefined;
export interface RawSubscription {
  pricePerSeat?: number;
  id: string;
  name: string;
  category?: string | null;
  vendor?: Named;
  plan: string;
  department?: Named;
  owner?: { id: string; name: string | null } | null;
  seatsPaid: number;
  seatsUsed30d: number;
  yearlyCost: number;
  renewalDate: string | null;
  status: 'ACTIVE' | 'CANCELLING' | 'CANCELLED' | 'NOT_APPROVED';
  attention: { kind: Attention; note: string };
}
interface RawPage {
  items: RawSubscription[];
  nextCursor: string | null;
  counts: SubscriptionCounts;
}
interface RawOptions {
  departments: ({ id: string; name: string } | string)[];
  owners: { id: string; name: string }[];
  billingCycles: string[];
}

const nameOf = (v: Named) => (typeof v === 'string' ? v : (v?.name ?? ''));

export const toSubscription = (r: RawSubscription): Subscription => ({
  id: r.id,
  name: r.name,
  category: r.category ?? 'Other',
  vendor: nameOf(r.vendor),
  plan: r.plan,
  department: nameOf(r.department),
  owner: r.owner ? { id: r.owner.id, name: r.owner.name ?? '' } : null,
  seatsUsed: r.seatsUsed30d,
  seatsPaid: r.seatsPaid,
  yearlyCost: r.yearlyCost,
  renewsOn: r.renewalDate,
  status:
    r.status === 'CANCELLED' ? 'cancelled' : r.status === 'CANCELLING' ? 'cancelling' : 'active',
  attention: r.attention,
});

/** The chips are the board's words; the server has its own names for them. */
const SERVER_FILTER: Record<Exclude<SubscriptionFilter, 'all' | 'cancelled'>, string> = {
  'needs-look': 'needsLook',
  'renewing-soon': 'renew60',
  overlapping: 'overlap',
};
const SERVER_SORT: Record<SubscriptionSort, string> = {
  name: 'name',
  cost: 'cost',
  renews: 'renewal',
};

/** The filters as the server wants them (also used by the CSV export). */
export function filterParams(q: SubscriptionQuery): URLSearchParams {
  const p = new URLSearchParams();
  const search = q.search?.trim();
  if (search) p.set('search', search);
  if (q.filter === 'cancelled') p.set('status', 'CANCELLED');
  else if (q.filter && q.filter !== 'all') p.set('filter', SERVER_FILTER[q.filter]);
  if (q.dept) p.set('dept', q.dept);
  if (q.owner) p.set('owner', q.owner);
  if (q.sort) {
    const desc = q.sort.startsWith('-');
    p.set('sort', SERVER_SORT[q.sort.replace(/^-/, '') as SubscriptionSort]);
    p.set('dir', desc ? 'desc' : 'asc');
  }
  return p;
}

export const SUBSCRIPTIONS_PAGE_SIZE = 25;

/** One page of GET /subscriptions. `cursor` is whatever the last page sent as nextCursor. */
export async function listSubscriptions(
  q: SubscriptionQuery,
  cursor?: string,
  signal?: AbortSignal,
  limit = SUBSCRIPTIONS_PAGE_SIZE,
): Promise<SubscriptionsPage> {
  const p = filterParams(q);
  p.set('limit', String(limit));
  if (cursor) p.set('cursor', cursor);
  const raw = await api<RawPage>(`/subscriptions?${p.toString()}`, { signal });
  return {
    items: raw.items.map(toSubscription),
    nextCursor: raw.nextCursor ?? null,
    counts: raw.counts,
  };
}

/** Downloads GET /subscriptions/export.csv with the filters on screen; resolves to how many apps it holds. */
export async function exportSubscriptionsCsv(q: SubscriptionQuery): Promise<number> {
  const qs = filterParams(q).toString();
  const text = await apiText(`/subscriptions/export.csv${qs ? `?${qs}` : ''}`);
  downloadFile('subscriptions.csv', text);
  return Math.max(parseCsv(text).length - 1, 0);
}

/** Department names to ids, kept from the last options call: the real API wants ids. */
let departmentIds = new Map<string, string>();

/** What the server wants for a department: its id (the mock has no ids, so the name stands in). */
export const departmentIdOf = (name: string) => departmentIds.get(name) ?? name;

async function optionsFromApi(): Promise<SubscriptionOptions> {
  const raw = await api<RawOptions>('/subscriptions/options');
  const departments = raw.departments.map((d) => (typeof d === 'string' ? { id: d, name: d } : d));
  departmentIds = new Map(departments.map((d) => [d.name, d.id]));
  return {
    departments: departments.map((d) => d.name),
    owners: raw.owners,
    billingCycles: raw.billingCycles.map((c) => c.toLowerCase() as BillingCycle),
  };
}

const perSeat = (total: number, seats: number) =>
  Math.round((total / Math.max(seats, 1)) * 100) / 100;

// ---------------------------------------------------------------- what the screen calls

export const getSubscriptionOptions = () =>
  env.enableMsw ? api<SubscriptionOptions>('/subscriptions/options') : optionsFromApi();

/** JSON, or multipart (`data` + `file`) when a contract was chosen, as the manual-entry API does. */
const asBody = (payload: object, file: File | null | undefined) => {
  if (!file) return payload;
  const body = new FormData();
  body.append('data', JSON.stringify(payload));
  body.append('contract', file);
  return body;
};

export async function createSubscription(
  body: NewSubscription,
  contract?: File | null,
): Promise<Subscription> {
  if (env.enableMsw) {
    const { contractFileName: _name, ...rest } = body;
    return api<Subscription>('/subscriptions', { method: 'POST', body: asBody(rest, contract) });
  }
  if (departmentIds.size === 0) await optionsFromApi();
  const created = await api<RawSubscription>('/subscriptions', {
    method: 'POST',
    body: asBody(
      {
        name: body.name,
        vendor: body.vendor,
        plan: body.plan,
        seatsPaid: body.seatsPaid,
        pricePerSeat: perSeat(body.price, body.seatsPaid),
        billingCycle: body.billingCycle === 'monthly' ? 'MONTHLY' : 'YEARLY',
        renewalDate: body.renewsOn || null,
        ownerUserId: body.ownerId || null,
        departmentId: departmentIds.get(body.department) ?? null,
      },
      contract,
    ),
  });
  return toSubscription(created);
}

/** Gives every listed app to one owner. */
export async function bulkChangeOwner(
  ids: string[],
  ownerId: string,
): Promise<{ updated: number }> {
  return api<{ updated: number }>('/subscriptions/bulk', {
    method: 'PATCH',
    body: { ids, ownerUserId: ownerId },
  });
}
