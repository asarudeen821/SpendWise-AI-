import type { Role } from '@/api/auth';
import {
  isAnomalyType,
  type AnomalyType,
  type ReportFormat,
  type ReportFrequency,
  type ReportWhat,
} from '@/api/reports';

interface TypeLook {
  label: string;
  className: string;
}

/** The type pill in "Unusual spending and price changes": its words and colours. */
export const ANOMALY_TYPE: Record<AnomalyType, TypeLook> = {
  PRICE_TREND: { label: 'Price going up', className: 'bg-[#faf6f5] text-[#5a3a3a]' },
  SPEND_ANOMALY: { label: 'Spending jump', className: 'bg-[#fef3c7] text-[#92400e]' },
  CONTRACT_MISMATCH: {
    label: "Bill doesn't match contract",
    className: 'bg-[#fee2e2] text-[#991b1b]',
  },
  SHADOW_SPEND: { label: 'Spend on an unknown app', className: 'bg-[#f4ecea] text-[#4A3C3C]' },
};

/** A type the server added after this screen was built: shown plainly, never a crash. */
export const UNKNOWN_TYPE: TypeLook = {
  label: 'Other finding',
  className: 'border border-border bg-card text-muted-foreground',
};

export const anomalyTypeOf = (type: string): TypeLook =>
  isAnomalyType(type) ? ANOMALY_TYPE[type] : UNKNOWN_TYPE;

/** "What" in the New report dialog, in the server's own words (services/reports/scheduled.ts WHAT_LABEL). */
export const REPORT_WHATS: { value: ReportWhat; label: string }[] = [
  { value: 'SPEND_SUMMARY', label: 'Spend summary' },
  { value: 'RENEWALS', label: 'Renewals coming up' },
  { value: 'SAVINGS', label: 'Savings progress' },
  { value: 'ANOMALIES', label: 'Unusual spending and price changes' },
  { value: 'LICENCES', label: 'Unused licences' },
  { value: 'PILOT', label: 'Pilot results' },
];

/** "How often" in the New report dialog, and the cron each one is sent as (9:00, Asia/Kolkata). */
export const REPORT_FREQUENCIES: { value: ReportFrequency; label: string; cron: string }[] = [
  { value: 'WEEKLY', label: 'Weekly', cron: '0 9 * * 1' },
  { value: 'MONTHLY', label: 'Monthly', cron: '0 9 1 * *' },
  { value: 'QUARTERLY', label: 'Quarterly', cron: '0 9 1 1,4,7,10 *' },
];

export const cronOf = (frequency: ReportFrequency) =>
  REPORT_FREQUENCIES.find((f) => f.value === frequency)!.cron;

/** "Weekly spend summary": the name the dialog suggests until the person types their own. */
export function suggestedName(what: ReportWhat, frequency: ReportFrequency): string {
  const often = REPORT_FREQUENCIES.find((f) => f.value === frequency)!.label;
  const label = REPORT_WHATS.find((w) => w.value === what)!.label;
  return `${often} ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
}

export const REPORT_FORMATS: { value: ReportFormat; label: string }[] = [
  { value: 'PDF', label: 'PDF' },
  { value: 'EXCEL', label: 'Excel' },
  { value: 'EMAIL', label: 'Email' },
];

export const formatLabel = (format: string) =>
  REPORT_FORMATS.find((f) => f.value === format)?.label ?? format;

/*
 * Who may do what on this screen. Actions a role cannot take are hidden, never only disabled.
 * Everyone in the company can read the page and download the pilot PDF.
 */

/** Mark a finding as checked: the people who look after spending. */
export const canCheckAnomalies = (role: Role) =>
  role === 'OWNER' || role === 'ADMIN' || role === 'FINANCE' || role === 'PROCUREMENT';

/** Turn alerts on and off for the whole company. */
export const canManageAlerts = (role: Role) => role === 'OWNER' || role === 'ADMIN';

/** Create reports and send one now. */
export const canManageReports = (role: Role) =>
  role === 'OWNER' || role === 'ADMIN' || role === 'FINANCE';
