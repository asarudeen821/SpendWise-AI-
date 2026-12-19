import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const REPORT_WHAT = ['PILOT', 'SPEND_SUMMARY', 'RENEWALS', 'SAVINGS', 'ANOMALIES', 'LICENCES'] as const;
export type ReportWhat = (typeof REPORT_WHAT)[number];
export const REPORT_FORMATS = ['PDF', 'EXCEL', 'EMAIL'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

export interface IScheduledReport {
  _id: string;
  merchantId: string;
  name: string;
  what: ReportWhat;
  cron: string;
  recipients: string[];
  format: ReportFormat;
  lastRunAt: Date | null;
  nextRunAt: Date | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ScheduledReport = HydratedDocument<IScheduledReport>;

const schema = createSchema<IScheduledReport>(
  {
    merchantId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    what: { type: String, enum: REPORT_WHAT, required: true },
    cron: { type: String, required: true },
    recipients: { type: [String], required: true, default: [] },
    format: { type: String, enum: REPORT_FORMATS, required: true },
    lastRunAt: { type: Date, default: null },
    nextRunAt: { type: Date, default: null },
    createdBy: { type: String, default: null },
  },
  { collection: 'scheduled_reports' },
);

export const ScheduledReport = getOrCreateModel<IScheduledReport>('ScheduledReport', schema);
