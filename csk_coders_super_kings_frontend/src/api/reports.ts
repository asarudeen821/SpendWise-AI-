import { api, apiStream } from './api';
import type { Role } from './auth';

/** An amount of money as the server sends it (moneyOut): the number and the words to show. */
export interface Money {
  value: number;
  /** "₹4.8 L" */
  formatted: string;
}

// ---- Pilot results -----------------------------------------------------------------------------

export type PilotMetricKey =
  'yearlySpend' | 'seatsInUse' | 'unusedSeats' | 'renewalsInTime' | 'newSeatsBought';

export interface PilotMetric {
  key: PilotMetricKey;
  /** "Yearly spend" */
  label: string;
  before: number;
  after: number;
  /** "₹1.02 Cr", "71%", "318" */
  beforeFormatted: string;
  afterFormatted: string;
  /** "−₹4.8 L", "+15 points" */
  changeFormatted: string;
  /** Spend, unused seats and new seats are better when they go down. */
  lowerIsBetter: boolean;
}

export interface PilotReport {
  /** "Pilot results: Design, Sales and IT" */
  title: string;
  teams: string[];
  /** Date-only strings: "2026-09-01" and "2026-11-30". */
  beforeDate: string;
  afterDate: string;
  metrics: PilotMetric[];
  summary: {
    spend: Money;
    savingsFound: Money;
    applied: Money;
    /** Realised (verified on invoices) */
    realised: Money;
  };
}

export const getPilotReport = () => api<PilotReport>('/reports/pilot');

/** The pilot report as a PDF file, made by the server. */
export async function downloadPilotPdf(): Promise<void> {
  const res = await apiStream('/reports/pilot.pdf');
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = 'spendwise-pilot-results.pdf';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before the link stops working
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- Unusual spending and price changes --------------------------------------------------------

/** The four rules the backend runs (models/Anomaly.ts ANOMALY_TYPES). */
export const ANOMALY_TYPES = [
  'PRICE_TREND',
  'SPEND_ANOMALY',
  'CONTRACT_MISMATCH',
  'SHADOW_SPEND',
] as const;
export type AnomalyType = (typeof ANOMALY_TYPES)[number];
export type AnomalyStatus = 'OPEN' | 'CHECKED';

export const isAnomalyType = (v: string): v is AnomalyType =>
  (ANOMALY_TYPES as readonly string[]).includes(v);

export interface Anomaly {
  id: string;
  /**
   * One of AnomalyType. Typed as a string because a newer server may add a rule
   * this screen does not know yet: it shows with a neutral label instead of crashing.
   */
  type: string;
  /** A subscription, or (shadow spend) an app found on cards. */
  app: { id: string | null; name: string; kind: 'SUBSCRIPTION' | 'APPLICATION' };
  /** What we noticed, in plain words. */
  noticed: string;
  /** "+₹3.8 L a year", "+73%" */
  change: string;
  changePct: number | null;
  amount: Money | null;
  details: Record<string, unknown> | null;
  status: AnomalyStatus;
  checkedAt: string | null;
  checkedBy: { id: string; name: string } | null;
  detectedAt: string;
}

export interface AnomalyList {
  items: Anomaly[];
  nextCursor: string | null;
  counts: { open: number; checked: number };
}

export const getAnomalies = () => api<AnomalyList>('/reports/anomalies');

/** Marks a finding as checked, or back to open (Undo). */
export const setAnomalyStatus = (id: string, status: AnomalyStatus) =>
  api<Anomaly>(`/reports/anomalies/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { status },
  });

// ---- Alerts ------------------------------------------------------------------------------------

export interface AlertRule {
  /** "renewal_notice" */
  key: string;
  /** "Renewal notice date is near" */
  name: string;
  /** When it is sent. */
  description: string;
  on: boolean;
  /** The same as `on` (the web app's name for it). */
  enabled: boolean;
  recipientsRoles: Role[];
  /** Who gets told, as role labels: ["App owners", "Procurement"] */
  recipients: string[];
}

export interface AlertList {
  items: AlertRule[];
  preference?: { delivery: 'INSTANT' | 'DAILY_DIGEST'; source: 'YOU' | 'COMPANY' };
}

export const getAlerts = () => api<AlertList>('/alerts');

/** Turns one alert on or off. */
export const setAlertEnabled = (key: string, enabled: boolean) =>
  api<AlertRule>('/alerts', { method: 'PATCH', body: { key, enabled } });

// ---- Reports sent automatically ----------------------------------------------------------------

/** models/ScheduledReport.ts REPORT_WHAT */
export type ReportWhat =
  'PILOT' | 'SPEND_SUMMARY' | 'RENEWALS' | 'SAVINGS' | 'ANOMALIES' | 'LICENCES';
/** PDF / EXCEL are attached to the email; EMAIL puts the numbers in the email itself. */
export type ReportFormat = 'PDF' | 'EXCEL' | 'EMAIL';
/** The friendly choice in the New report dialog; the server only ever sees the cron. */
export type ReportFrequency = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY';

export interface ScheduledReport {
  id: string;
  /** "Monthly spend summary" */
  name: string;
  what: ReportWhat;
  /** "Spend summary" */
  whatLabel: string;
  /** "0 9 1 * *" (Asia/Kolkata time) */
  cron: string;
  /** The server's own wording of the cron, used when we can't word it ourselves. */
  schedule?: string;
  recipients: string[];
  format: ReportFormat;
  nextRunAt: string | null;
  lastRunAt: string | null;
}

export interface ScheduledReportList {
  items: ScheduledReport[];
  nextCursor: string | null;
}

/** Exactly what the strict validator (newReportBody) takes: nothing more. */
export interface NewScheduledReport {
  name: string;
  what: ReportWhat;
  cron: string;
  recipients: string[];
  format: ReportFormat;
}

export interface ReportRun {
  report: ScheduledReport;
  /** "Monthly spend summary is on its way to 2 people" */
  message: string;
  sentAt: string;
}

export const getScheduledReports = () => api<ScheduledReportList>('/reports/scheduled');

export const createScheduledReport = (input: NewScheduledReport) =>
  api<ScheduledReport>('/reports/scheduled', {
    method: 'POST',
    body: {
      name: input.name,
      what: input.what,
      cron: input.cron,
      recipients: input.recipients,
      format: input.format,
    },
  });

/** "Get it now": makes the report straight away and sends it. */
export const runReport = (id: string) =>
  api<ReportRun>(`/reports/${encodeURIComponent(id)}/run`, { method: 'POST', body: {} });
