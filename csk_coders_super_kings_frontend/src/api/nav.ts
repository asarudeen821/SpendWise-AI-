import { api } from './api';

/** Badge numbers for the sidebar. Missing keys mean "no badge". */
export interface NavCounts {
  subscriptions?: number;
  applications?: number;
  vendors?: number;
  contracts?: number;
  licences?: number;
  people?: number;
  recommendations?: number;
  approvals?: number;
  execution?: number;
  renewals?: number;
  integrationIssues?: number;
}

export const navKeys = {
  counts: (companyId: string | null) => ['nav', companyId, 'counts'] as const,
};

export const getNavCounts = (signal?: AbortSignal) => api<NavCounts>('/nav/counts', { signal });
