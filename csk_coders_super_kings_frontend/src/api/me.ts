import { api } from './api';
import type { Membership, User } from './auth';
import { normalizeCompanyMemberships, type RawCompanyMembership } from './normalize';

/** The backend sends PAUSED; SUSPENDED is the older mock spelling. */
export type CompanyStatus = 'ACTIVE' | 'PAUSED' | 'SUSPENDED';

/** A membership with what the company picker shows on each card. */
export interface CompanyMembership extends Membership {
  status: CompanyStatus;
  /** Approvals waiting on this person. */
  pendingForYou: number;
  /** ISO time, or null if never opened. */
  lastOpenedAt: string | null;
  /** Optional until the backend adds them; the card hides a missing line. */
  appCount?: number;
  savingsFoundInr?: number;
}

export type Me = User;

export const meKeys = {
  me: ['me'] as const,
  memberships: ['me', 'memberships'] as const,
};

export const getMe = () => api<Me>('/me');

export const getMemberships = async () =>
  normalizeCompanyMemberships(await api<RawCompanyMembership[]>('/me/memberships'));

/** Records which company was opened last. The backend still calls a company a merchant. */
export const updateMe = (body: { lastMerchantId: string }) =>
  api<void>('/me', { method: 'PATCH', body });
