import type { Membership, SessionResponse } from './auth';
import type { CompanyMembership } from './me';

/** A membership as the real backend sends it (merchantId) or as the mock sends it (companyId). */
type RawMembership = Omit<Membership, 'companyId'> & {
  companyId?: string;
  merchantId?: string;
  status?: string;
};

/**
 * The backend calls a company a "merchant". The app calls it companyId everywhere,
 * so map it once here and nothing else has to know.
 */
export function normalizeMemberships(list: RawMembership[]): Membership[] {
  return list.map(({ merchantId, status: _status, ...rest }) => ({
    ...rest,
    companyId: rest.companyId ?? merchantId ?? '',
  }));
}

/** /api/me/memberships: the same mapping, keeping the picker's extra fields. */
export type RawCompanyMembership = Omit<CompanyMembership, 'companyId' | 'logoUrl'> & {
  companyId?: string;
  merchantId?: string;
  logoUrl?: string | null;
};

export function normalizeCompanyMemberships(list: RawCompanyMembership[]): CompanyMembership[] {
  return list.map(({ merchantId, logoUrl, ...rest }) => ({
    ...rest,
    companyId: rest.companyId ?? merchantId ?? '',
    ...(logoUrl ? { logoUrl } : {}),
  }));
}

export function normalizeSession<T extends { memberships: unknown }>(
  data: T,
): Omit<T, 'memberships'> & Pick<SessionResponse, 'memberships'> {
  return { ...data, memberships: normalizeMemberships(data.memberships as RawMembership[]) };
}
