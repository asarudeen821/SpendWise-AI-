import { api } from './api';

/** Money as the API sends it: rupees plus a display string like "₹69.3 L". */
export interface Money {
  value: number;
  formatted: string;
}

export interface VendorListItem {
  id: string;
  name: string;
  category: string | null;
  website: string | null;
  /** The two biggest subscriptions, e.g. "Microsoft 365 E3, Teams Premium". */
  products: string | null;
  appsCount: number;
  yearlySpend: Money;
  /** 0.244 = 24% of all software spend. */
  shareOfSpend: number;
  /** 0.06 = up 6% on last year. Null when there is no spend history. */
  changeVsLastYear: number | null;
  /** Date only, e.g. "2027-03-31". */
  nextRenewal: string | null;
}

export interface VendorSummary {
  vendors: number;
  subscriptions: number;
  yearlySpend: Money;
  changeVsLastYear: number | null;
  top5Share: number;
  renewingSoon: { days: number; vendors: number; atStake: Money };
}

export interface VendorListResponse {
  items: VendorListItem[];
  nextCursor: string | null;
  /** Vendors matching the search. */
  total: number;
  /** Whole company, whatever the search. */
  summary: VendorSummary;
}

export interface AccountManager {
  name: string;
  email: string | null;
  phone: string | null;
}

export interface VendorApp {
  id: string;
  name: string;
  category: string | null;
  status: 'ACTIVE' | 'TRIAL' | 'RETIRED';
  seatsPurchased: number;
  seatsUsed: number;
  annualCost: Money;
  renewalDate: string | null;
}

export interface VendorContract {
  id: string;
  reference: string;
  appId: string | null;
  appName: string | null;
  startDate: string;
  endDate: string;
  value: Money;
  autoRenew: boolean;
}

export interface VendorRecommendation {
  id: string;
  title: string;
  type: 'UNUSED_SEATS' | 'DUPLICATE_APP' | 'RENEWAL_NEGOTIATION' | 'DOWNGRADE_PLAN';
  appId: string | null;
  appName: string | null;
  amount: Money;
}

export interface SpendPoint {
  label: string;
  amount: Money;
}

export interface VendorDetail {
  id: string;
  name: string;
  category: string | null;
  contactEmail: string | null;
  website: string | null;
  accountManager: AccountManager | null;
  notes: string | null;
  products: string | null;
  updatedAt: string;
  kpis: {
    yearlySpend: Money;
    shareOfSpend: number;
    changeVsLastYear: number | null;
    appsCount: number;
    contractsCount: number;
    nextRenewal: string | null;
  };
  apps: VendorApp[];
  contracts: VendorContract[];
  /** Oldest first: 4 twelve-month periods, labelled by the year they end in. */
  spendByYear: SpendPoint[];
  /** Oldest first: the last 4 complete quarters. */
  spendByQuarter: SpendPoint[];
  openRecommendations: VendorRecommendation[];
  openSavingsTotal: Money;
}

export interface VendorBrief {
  text: string;
  /** Who wrote it: Gemini, Groq (backup) or the fixed template. */
  source: 'gemini' | 'groq' | 'rules';
  generatedAt: string;
}

export interface VendorUpdate {
  accountManager?: AccountManager | null;
  notes?: string | null;
  website?: string | null;
}

/** The vendor as PATCH and merge return it (no figures). */
export interface VendorRecord {
  id: string;
  name: string;
  website: string | null;
  accountManager: AccountManager | null;
  notes: string | null;
}

export interface MergeResult {
  vendor: VendorRecord;
  mergedVendorId: string;
  moved: { apps: number; contracts: number; spendRecords: number };
}

export const getVendors = (search = '') => {
  const q = new URLSearchParams({ sort: 'spend', limit: '100' });
  if (search.trim()) q.set('search', search.trim());
  return api<VendorListResponse>(`/vendors?${q.toString()}`);
};

export const getVendor = (id: string) => api<VendorDetail>(`/vendors/${encodeURIComponent(id)}`);

export const getVendorBrief = (id: string) =>
  api<VendorBrief>(`/vendors/${encodeURIComponent(id)}/brief`);

export const refreshVendorBrief = (id: string) =>
  api<VendorBrief>(`/vendors/${encodeURIComponent(id)}/brief/refresh`, { method: 'POST' });

export const updateVendor = (id: string, body: VendorUpdate) =>
  api<VendorRecord>(`/vendors/${encodeURIComponent(id)}`, { method: 'PATCH', body });

export const mergeVendor = (id: string, intoVendorId: string) =>
  api<MergeResult>(`/vendors/${encodeURIComponent(id)}/merge`, {
    method: 'POST',
    body: { intoVendorId },
  });
