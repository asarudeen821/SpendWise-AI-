import { api } from './api';
import type { Role } from './auth';

/** Applications: every app people use at the company, bought through procurement or not (shadow IT). */

export type ApplicationStatus = 'APPROVED' | 'NOT_APPROVED' | 'UNDER_REVIEW' | 'BLOCKED';
export type FoundBy = 'PROCUREMENT' | 'SSO' | 'CARD' | 'BROWSER';
export type FlagAction = 'BLOCK' | 'REPLACE';

export interface Money {
  value: number;
  formatted: string;
}

export interface Application {
  id: string;
  name: string;
  category: string | null;
  owner: { id: string; name: string } | null;
  /** The person who asked for it to be approved (under review). */
  requestedBy: string | null;
  status: ApplicationStatus;
  foundBy: FoundBy[];
  /** "Procurement contract", "Google sign-in (37 people)", "Company card, 14 payments" … */
  foundVia: string;
  users: number;
  subscriptions: number;
  yearlySpend: Money;
  /** Not approved and nothing paid: shown as "Free plan". */
  freePlan: boolean;
  /** The "What to do" sentence. */
  advice: string;
  /** An approved app that does the same job; `label` is the short name for "Move to …". */
  alternative: { id: string; name: string; label: string } | null;
  flagAction: FlagAction | null;
  reviewRequestedAt: string | null;
  firstSeenAt: string;
}

export interface ApplicationKpis {
  inUse: number;
  paid: number;
  freeOrPersonal: number;
  approved: number;
  notApproved: number;
  notApprovedYearlySpend: Money;
  overlapping: number;
  foundThisMonth: number;
}

export interface ApplicationCounts {
  all: number;
  approved: number;
  notApproved: number;
  underReview: number;
  blocked: number;
  sso: number;
  card: number;
}

export interface ApplicationsResponse {
  items: Application[];
  nextCursor: string | null;
  /** Rows matching the filters (all pages). */
  total: number;
  /** For the whole company, whatever the filters. */
  kpis: ApplicationKpis;
  counts: ApplicationCounts;
}

export interface ApplicationsQuery {
  status?: ApplicationStatus;
  foundBy?: FoundBy;
  q?: string;
}

export interface ApplicationOptions {
  owners: { id: string; name: string; role: Role }[];
  alternatives: { id: string; name: string; category: string | null }[];
}

export interface ApproveInput {
  ownerUserId: string;
  plan?: string;
  seats?: number;
  yearlyCost?: number;
}

export interface NewApplication extends ApproveInput {
  name: string;
  category?: string;
}

export interface FlagInput {
  action: FlagAction;
  alternativeAppId?: string;
  note?: string;
}

export interface DecisionResult {
  application: Application;
}
export interface ApproveResult extends DecisionResult {
  subscription: { id: string; name: string };
  owner: string;
}
export interface FlagResult extends DecisionResult {
  /** People told by email. */
  notified: number;
  savingId: string | null;
  saving: { id: string; amount: number; formatted: string } | null;
}
export interface AskOwnerResult extends DecisionResult {
  owner: string;
}

export const PAGE_SIZE = 25;

const toQuery = (q: ApplicationsQuery, cursor?: string) => {
  const p = new URLSearchParams();
  if (q.status) p.set('status', q.status);
  if (q.foundBy) p.set('foundBy', q.foundBy);
  if (q.q) p.set('q', q.q);
  p.set('limit', String(PAGE_SIZE));
  if (cursor) p.set('cursor', cursor);
  return `?${p.toString()}`;
};

export const getApplications = (q: ApplicationsQuery, cursor?: string) =>
  api<ApplicationsResponse>(`/applications${toQuery(q, cursor)}`);

export const getApplicationOptions = () => api<ApplicationOptions>('/applications/options');

export const createApplication = (body: NewApplication) =>
  api<ApproveResult>('/applications', { method: 'POST', body });

export const approveApplication = (id: string, body: ApproveInput) =>
  api<ApproveResult>(`/applications/${id}/approve`, { method: 'POST', body });

export const flagApplication = (id: string, body: FlagInput) =>
  api<FlagResult>(`/applications/${id}/flag`, { method: 'POST', body });

export const askOwner = (id: string, body: { ownerUserId: string; note?: string }) =>
  api<AskOwnerResult>(`/applications/${id}/ask-owner`, { method: 'POST', body });

export const undoApplicationDecision = (id: string) =>
  api<DecisionResult & { undone: string }>(`/applications/${id}/undo`, { method: 'POST' });

/** Still waiting for a decision (not approved, or under review). */
export const isPending = (a: Pick<Application, 'status'>) =>
  a.status === 'NOT_APPROVED' || a.status === 'UNDER_REVIEW';
