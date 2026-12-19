import type { CompanyPlan, PlatformCompanyStatus } from '@/api/platform';

const CRORE = 1_00_00_000;

/** The KPI tile always reads in crores: 41_20_00_000 -> "₹41.2 Cr", 0 -> "₹0 Cr". */
export function formatCrore(amount: number): string {
  const value = Number((amount / CRORE).toFixed(amount >= CRORE ? 1 : 2));
  return `₹${value.toLocaleString('en-IN')} Cr`;
}

export const PLAN_LABEL: Record<CompanyPlan, string> = {
  FREE: 'Free',
  STARTER: 'Starter',
  GROWTH: 'Growth',
  ENTERPRISE: 'Enterprise',
};

export const STATUS_LABEL: Record<PlatformCompanyStatus, string> = {
  ACTIVE: 'Active',
  TRIAL: 'Trial',
  PAUSED: 'Paused',
};

/** "AC" for Acme Corp, "N" for Nova. */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
