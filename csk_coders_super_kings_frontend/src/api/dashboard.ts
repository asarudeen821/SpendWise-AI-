import { api } from './api';
import { normalizeNotification } from './notifications';
import { getOnboarding } from './onboarding';

/** Sidebar entries that can carry a count badge. */
export type NavCountKey =
  | 'subscriptions'
  | 'applications'
  | 'vendors'
  | 'contracts'
  | 'licences'
  | 'people'
  | 'recommendations'
  | 'approvals'
  | 'execution'
  | 'renewals'
  | 'integrations';

/** As the dashboard API sends them; Savings ideas reads the same keys from ?waste=. */
export const WASTE_KEYS = ['unused', 'rarely-used', 'duplicate-tools', 'leavers'] as const;
export type WasteKey = (typeof WASTE_KEYS)[number];
export const isWasteKey = (k: unknown): k is WasteKey =>
  typeof k === 'string' && (WASTE_KEYS as readonly string[]).includes(k);

export interface WasteRow {
  key: WasteKey;
  label: string;
  count: number;
  unit: 'seats' | 'overlaps';
  /** Rupees a year. */
  amount: number;
}

export interface DashboardSummary {
  company: { name: string };
  /** True while the company is still showing demo numbers. */
  isSample: boolean;
  lastSyncedAt: string;
  /** Answers to "Your 5 big questions". Money is rupees a year. */
  five: {
    apps: number;
    yearlySpend: number;
    seatsInUse: number;
    seatsTotal: number;
    unusedSeats: number;
    unusedValue: number;
    renewingIn60Days: number;
    needDecision: number;
    savingsPerYear: number;
    savingsPercent: number;
  };
  kpis: {
    yearlySpend: number;
    apps: number;
    vendors: number;
    seatsInUse: number;
    seatsTotal: number;
    savingsFound: number;
    savingsPercent: number;
    renewingSoon: number;
    needDecisionThisWeek: number;
  };
  waste: WasteRow[];
  savingsStages: {
    identified: { amount: number; ideas: number };
    approved: { amount: number; changes: number };
    avoided: { amount: number };
    realised: { amount: number };
  };
  /** Count badges for the sidebar. A string (e.g. "1 issue") is shown as it is. */
  navCounts: Partial<Record<NavCountKey, number | string>>;
}

export type NextStepTag = 'due_today' | 'due_tomorrow' | 'due_soon' | 'waiting' | 'new';

export interface NextStep {
  id: string;
  tag: NextStepTag;
  text: string;
  actionLabel: string;
  /** Page inside the company, e.g. "renewals?vendor=docusign". */
  page: string;
  /** Who may use the action: anyone, or only people who can approve. */
  needs: 'view' | 'approve';
}

export interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
  page: string;
}

export interface NextStepsResponse {
  steps: NextStep[];
  gettingStarted: ChecklistItem[];
}

export type NotificationCategory = 'approvals' | 'renewals' | 'savings' | 'system';

export interface AppNotification {
  id: string;
  title: string;
  /** One line under the title. */
  body?: string;
  createdAt: string;
  read: boolean;
  page: string;
  /** Approvals, Renewals, Savings; System also covers execution and security. */
  category?: NotificationCategory;
  /** The button on the row, e.g. "Decide". */
  action?: string;
}

export interface NotificationsResponse {
  items: AppNotification[];
  unreadCount: number;
}

/*
 * The real backend sends the summary as display-ready lists plus a "totals" block of plain numbers;
 * the screens read the shape above. The mock already sends the screen shape, so it passes straight through.
 */
interface ApiStage {
  count: number;
  amount: number;
}
interface ApiSummary {
  kpis: unknown;
  waste: {
    key: string;
    label: string;
    unit: 'seats' | 'overlaps';
    count: number;
    amount: number;
  }[];
  savingsStages: {
    identified: ApiStage;
    approved: ApiStage;
    avoided: ApiStage;
    realised: ApiStage;
  };
  lastSyncedAt: string | null;
  totals?: {
    companyName: string;
    isSample: boolean;
    apps: number;
    vendors: number;
    yearlySpend: number;
    seatsPurchased: number;
    seatsUsed: number;
    unusedSeats: number;
    unusedValue: number;
    renewingIn60Days: number;
    needDecision: number;
    renewingIn7Days: number;
  };
}

const percent = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

function toDashboardSummary(s: ApiSummary): DashboardSummary {
  const t = s.totals;
  const found = s.savingsStages.identified.amount;
  const savingsPercent = percent(found, t?.yearlySpend ?? 0);
  const apps = t?.apps ?? 0;
  return {
    company: { name: t?.companyName ?? '' },
    isSample: t?.isSample ?? false,
    lastSyncedAt: s.lastSyncedAt ?? new Date().toISOString(),
    five: {
      apps,
      yearlySpend: t?.yearlySpend ?? 0,
      seatsInUse: t?.seatsUsed ?? 0,
      seatsTotal: t?.seatsPurchased ?? 0,
      unusedSeats: t?.unusedSeats ?? 0,
      unusedValue: t?.unusedValue ?? 0,
      renewingIn60Days: t?.renewingIn60Days ?? 0,
      needDecision: t?.needDecision ?? 0,
      savingsPerYear: found,
      savingsPercent,
    },
    kpis: {
      yearlySpend: t?.yearlySpend ?? 0,
      apps,
      vendors: t?.vendors ?? 0,
      seatsInUse: t?.seatsUsed ?? 0,
      seatsTotal: t?.seatsPurchased ?? 0,
      savingsFound: found,
      savingsPercent,
      renewingSoon: t?.renewingIn60Days ?? 0,
      needDecisionThisWeek: t?.renewingIn7Days ?? 0,
    },
    // A bar we don't know how to link is left out rather than pointed at the wrong ideas
    waste: s.waste.flatMap((w) =>
      isWasteKey(w.key)
        ? [{ key: w.key, label: w.label, count: w.count, unit: w.unit, amount: w.amount }]
        : [],
    ),
    savingsStages: {
      identified: { amount: found, ideas: s.savingsStages.identified.count },
      approved: {
        amount: s.savingsStages.approved.amount,
        changes: s.savingsStages.approved.count,
      },
      avoided: { amount: s.savingsStages.avoided.amount },
      realised: { amount: s.savingsStages.realised.amount },
    },
    navCounts: {
      applications: apps,
      vendors: t?.vendors ?? 0,
      renewals: t?.renewingIn60Days ?? 0,
      recommendations: s.savingsStages.identified.count,
    },
  };
}

/**
 * The company a request is for, sent as X-Merchant-Id. Passing it keeps the header equal to the
 * company in the query key; without it the session's current company is used.
 */
const forCompany = (companyId?: string | null): { headers?: Record<string, string> } =>
  companyId ? { headers: { 'X-Merchant-Id': companyId } } : {};

export async function getDashboardSummary(companyId?: string | null): Promise<DashboardSummary> {
  const data = await api<DashboardSummary | ApiSummary>(
    '/dashboard/summary',
    forCompany(companyId),
  );
  return Array.isArray(data.kpis)
    ? toDashboardSummary(data as ApiSummary)
    : (data as DashboardSummary);
}

interface ApiNextStep {
  tag: string;
  text: string;
  action: string;
  href: string;
}

const TAGS: Record<string, NextStepTag> = { Waiting: 'waiting', New: 'new' };
const tagOf = (tag: string): NextStepTag => {
  if (tag === 'Due today') return 'due_today';
  if (tag === 'Due tomorrow') return 'due_tomorrow';
  if (tag.startsWith('Due')) return 'due_soon';
  return TAGS[tag.split(' ')[0] ?? ''] ?? 'new';
};
/** "/m/acme/renewals?app=1" -> "renewals?app=1" (the screens add the company part). */
const pageOf = (href: string) => href.replace(/^\/m\/[^/]+\//, '');

export async function getNextSteps(companyId?: string | null): Promise<NextStepsResponse> {
  const data = await api<NextStepsResponse | { items: ApiNextStep[] }>(
    '/dashboard/next-steps',
    forCompany(companyId),
  );
  // "Getting started" is the server's checklist (GET /onboarding), worked out from the company's rows.
  const setup = await getOnboarding(forCompany(companyId)).catch(() => null);
  const fromServer = setup?.checklist.length
    ? setup.checklist.map((c) => ({ id: c.key, label: c.label, done: c.done, page: c.href }))
    : null;
  if ('steps' in data) return fromServer ? { ...data, gettingStarted: fromServer } : data;

  // Someone who can't read setup progress (not an owner or admin) gets it from the company's numbers
  const summary = fromServer ? null : await getDashboardSummary(companyId).catch(() => null);
  const item = (id: string, label: string, done: boolean, page: string): ChecklistItem => ({
    id,
    label,
    done,
    page,
  });
  return {
    steps: data.items.map((s, i) => ({
      id: `step-${i + 1}`,
      tag: tagOf(s.tag),
      text: s.text,
      actionLabel: s.action,
      page: pageOf(s.href),
      needs: tagOf(s.tag) === 'waiting' ? 'approve' : 'view',
    })),
    gettingStarted: fromServer ?? [
      item('details', 'Company details', true, 'settings'),
      item('upload', 'Upload subscriptions', (summary?.kpis.apps ?? 0) > 0, 'subscriptions'),
      item('invite', 'Invite your team', false, 'people'),
      item('usage', 'Connect usage data', false, 'integrations'),
      item(
        'approve',
        'Approve your first saving',
        (summary?.savingsStages.approved.changes ?? 0) > 0,
        'approvals',
      ),
    ],
  };
}
export const getNotifications = async (
  limit = 5,
  companyId?: string | null,
): Promise<NotificationsResponse> => {
  const res = await api<{
    items: Parameters<typeof normalizeNotification>[0][];
    unreadCount: number;
  }>(`/notifications?limit=${limit}`, forCompany(companyId));
  return { items: res.items.map(normalizeNotification), unreadCount: res.unreadCount };
};

/** Returns the ids that were unread, so "Undo" can put them back. */
export const markAllNotificationsRead = () =>
  api<{ ids: string[] }>('/notifications/read-all', { method: 'POST' });
export const markNotificationsUnread = (ids: string[]) =>
  api<void>('/notifications/unread', { method: 'POST', body: { ids } });
