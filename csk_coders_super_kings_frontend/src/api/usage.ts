import { api } from './api';

/** Usage analytics: how much the software is really used, over time, by team and by app. */

export type UsagePeriod = '30d' | '90d' | '6m' | '12m';
export type UsageOrder = 'asc' | 'desc';

/** Filters every usage endpoint takes; they combine. */
export interface UsageQuery {
  period: UsagePeriod;
  /** A team (department) id. */
  dept?: string;
  /** Search text for app names. */
  app?: string;
}

export interface Money {
  value: number;
  formatted: string;
}

export interface UsageKpis {
  /** People who used at least one app in the last 30 days. */
  peopleActive: number;
  /** Change on the 30 days before, in %; null when there's nothing to compare with. */
  peopleActiveChangePct: number | null;
  seatsUsedPct: number;
  target: number;
  appsUnder50: number;
  appsUnder50YearlyCost: Money;
  appsPerPerson: number;
  topTeam: { name: string; appsPerPerson: number } | null;
}

export interface UsageSummary {
  kpis: UsageKpis;
  asOf: string;
}

export interface UsagePoint {
  date: string;
  /** "Jul" for a month, "4 Dec" for a day. */
  label: string;
  seatsUsedPct: number;
  activeSeats: number;
  paidSeats: number;
}

export interface UsageTrend {
  points: UsagePoint[];
  granularity: 'day' | 'month';
  target: number;
  caption: string;
  asOf: string;
}

export interface TeamUsage {
  departmentId: string;
  team: string;
  people: number;
  yearlyCost: Money;
  usedPct: number;
  activeSeats: number;
  paidSeats: number;
}

export interface AppUsage {
  /** The subscription; opens /applications/:id. */
  subscriptionId: string;
  app: string;
  usedPct: number;
  activeSeats: number;
  paidSeats: number;
  /** The savings idea about this app, if there is one ("See idea"). */
  ideaId: string | null;
}

export interface UsageImportResult {
  received: number;
  stored: number;
  unmatched: number;
  refreshed: boolean;
}

export function usageSearch(q: UsageQuery, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams({ period: q.period });
  if (q.dept) params.set('dept', q.dept);
  if (q.app) params.set('app', q.app);
  Object.entries(extra).forEach(([k, v]) => params.set(k, v));
  return `?${params.toString()}`;
}

export const getUsageSummary = (q: UsageQuery) =>
  api<UsageSummary>(`/usage/summary${usageSearch(q)}`);

export const getUsageTrend = (q: UsageQuery) => api<UsageTrend>(`/usage/trend${usageSearch(q)}`);

export const getUsageByTeam = (q: UsageQuery) =>
  api<{ items: TeamUsage[] }>(`/usage/by-team${usageSearch(q)}`);

export const getUsageApps = (q: UsageQuery, order: UsageOrder, limit: number) =>
  api<{ items: AppUsage[] }>(`/usage/apps${usageSearch(q, { order, limit: String(limit) })}`);

export const importUsage = (
  events: { email: string; app: string; day: string; actions?: number }[],
) => api<UsageImportResult>('/usage/events', { method: 'POST', body: { events } });
