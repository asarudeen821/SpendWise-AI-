import { api } from './api';

/*
 * Staff console (/api/platform). Shapes exactly as the backend sends them
 * (t024_csk_coders_super_kings_backend: services/platform.service.ts, validators/platform.ts).
 * The backend still calls a company a "merchant" in its URLs.
 */

export type CompanyPlan = 'FREE' | 'STARTER' | 'GROWTH' | 'ENTERPRISE';
export type PlatformCompanyStatus = 'ACTIVE' | 'TRIAL' | 'PAUSED';

export interface PlatformCompany {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  plan: CompanyPlan;
  users: number;
  apps: number;
  /** Rupees, last 12 months. */
  spendTracked: number;
  spendTrackedFormatted: string;
  /** ISO time, or null if nobody has done anything yet. */
  lastActiveAt: string | null;
  status: PlatformCompanyStatus;
}

export interface PlatformKpis {
  companies: number;
  activeThisWeek: number;
  /** Rupees across every company. */
  spendTracked: number;
  openIssues: number;
}

export interface PlatformStatusCounts {
  all: number;
  active: number;
  trial: number;
  paused: number;
}

export interface PlatformCompanyPage {
  items: PlatformCompany[];
  nextCursor: string | null;
  kpis: PlatformKpis;
  counts: PlatformStatusCounts;
}

export interface PlatformCompanyQuery {
  search?: string;
  status?: PlatformCompanyStatus;
  cursor?: string;
  limit?: number;
}

export interface ImpersonationResult {
  token: string;
  slug: string;
  /** ISO time, 30 minutes after it was issued. */
  expiresAt: string;
}

export const PAUSE_REASON_MIN = 10;
export const PAUSE_REASON_MAX = 500;

export function listPlatformCompanies(q: PlatformCompanyQuery): Promise<PlatformCompanyPage> {
  const params = new URLSearchParams();
  if (q.search) params.set('search', q.search);
  if (q.status) params.set('status', q.status);
  if (q.cursor) params.set('cursor', q.cursor);
  params.set('limit', String(q.limit ?? 25));
  return api<PlatformCompanyPage>(`/platform/merchants?${params}`);
}

export const pauseCompany = (id: string, reason: string) =>
  api<PlatformCompany>(`/platform/merchants/${encodeURIComponent(id)}/pause`, {
    method: 'POST',
    body: { reason },
  });

export const resumeCompany = (id: string, reason: string) =>
  api<PlatformCompany>(`/platform/merchants/${encodeURIComponent(id)}/resume`, {
    method: 'POST',
    body: { reason },
  });

export const viewCompanyReadOnly = (id: string) =>
  api<ImpersonationResult>(`/platform/impersonate/${encodeURIComponent(id)}`, { method: 'POST' });
