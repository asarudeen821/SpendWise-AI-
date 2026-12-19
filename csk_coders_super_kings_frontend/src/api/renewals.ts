import { api, apiText } from './api';

/** Renewals: every subscription and contract that renews from today on, with its notice date and what was decided. */

export interface Money {
  value: number;
  formatted: string;
}

export type RenewalWindow = '30' | '60' | '90' | 'all';
export type RenewalStatusFilter = 'needs_decision' | 'being_approved';
export type Suggestion = 'RENEW' | 'RENEW_FEWER' | 'RENEGOTIATE' | 'CANCEL';
export type RenewalChoice = 'RENEW' | 'CHANGE' | 'CANCEL';
export type RenewalStatus =
  | 'RENEWING_AS_IS'
  | 'BEING_APPROVED'
  | 'CHANGING'
  | 'CANCELLING'
  | 'AUTO_RENEWS'
  | 'NEEDS_DECISION'
  | 'UPCOMING';

export interface RenewalItem {
  id: string;
  kind: 'APP' | 'CONTRACT';
  appId: string | null;
  app: string;
  vendor: string | null;
  plan: string | null;
  /** YYYY-MM-DD */
  renewalDate: string;
  noticeDays: number;
  /** The last day to change or cancel: renewalDate - noticeDays. */
  noticeDate: string;
  daysToNotice: number;
  daysToRenewal: number;
  noticePassed: boolean;
  autoRenew: boolean;
  yearlyCost: Money;
  seatsPaid: number;
  seatsUsed: number | null;
  usePct: number | null;
  priceChangePct: number | null;
  suggestion: {
    choice: Suggestion;
    label: string;
    reason: string;
    seats: number | null;
    yearlySaving: Money;
  };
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

export interface RenewalsResponse {
  items: RenewalItem[];
  nextCursor: string | null;
  total: number;
  groups: { month: string; label: string; count: number; yearlyCost: Money }[];
  summary: {
    in30: { yearlyCost: Money; count: number };
    in90: { yearlyCost: Money; count: number };
    needDecision: { count: number; noticeTomorrow: number };
    savingsAtStake: Money;
    /** Every renewal from today on, whatever the window: 0 means none yet. */
    upcoming: number;
    counts: { all: number; needsDecision: number; beingApproved: number };
  };
  timeline: { id: string; app: string; date: string; status: RenewalStatus }[];
}

export interface RenewalsQuery {
  window: RenewalWindow;
  status?: RenewalStatusFilter;
}

export interface DecisionInput {
  choice: RenewalChoice;
  seats?: number;
  note?: string;
}

export interface DecisionResult {
  decision: {
    id: string;
    choice: RenewalChoice;
    seats: number | null;
    note: string | null;
    decidedAt: string;
    decidedBy: { id: string; name: string } | null;
  };
  idea: { id: string; action: string; title: string; yearlySaving: Money } | null;
  approval: { id: string; ref: string } | null;
  item: RenewalItem;
}

export interface UndoDecisionResult {
  item: RenewalItem;
  choice: RenewalChoice;
  removed: number;
}

export const PAGE_SIZE = 100;

export function renewalsSearch(q: RenewalsQuery, cursor?: string | null): string {
  const params = new URLSearchParams({ window: q.window, limit: String(PAGE_SIZE) });
  if (q.status) params.set('status', q.status);
  if (cursor) params.set('cursor', cursor);
  return `?${params.toString()}`;
}

export const getRenewals = (q: RenewalsQuery, cursor?: string | null) =>
  api<RenewalsResponse>(`/renewals${renewalsSearch(q, cursor)}`);

export const decideRenewal = (id: string, input: DecisionInput) =>
  api<DecisionResult>(`/renewals/${encodeURIComponent(id)}/decision`, {
    method: 'POST',
    body: input,
  });

export const undoRenewalDecision = (id: string) =>
  api<UndoDecisionResult>(`/renewals/${encodeURIComponent(id)}/decision/undo`, { method: 'POST' });

export const getRenewalIcs = (id: string) => apiText(`/renewals/${encodeURIComponent(id)}/ics`);

export const getAllRenewalsIcs = (window: RenewalWindow) =>
  apiText(`/renewals/ics?window=${encodeURIComponent(window)}`);

/** "zoom-business-notice.ics", as the API names it. */
export const icsFileName = (app: string) =>
  `${
    app
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'renewal'
  }-notice.ics`;
