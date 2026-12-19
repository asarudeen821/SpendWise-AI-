import { z } from 'zod';
import { cronProblem } from '../lib/cron';
import { ANOMALY_STATUSES, ANOMALY_TYPES } from '../models/Anomaly';
import { ROLES } from '../models/Membership';
import { DELIVERY_MODES } from '../models/NotificationPreference';
import { REPORT_FORMATS, REPORT_WHAT } from '../models/ScheduledReport';
import { ALERT_KEYS } from '../services/reports/alerts';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-09-01')
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), 'Not a real date');

/** ?teams=design,sales,it (or teams repeated). */
const teamList = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v : [v]).flatMap((s) => s.split(',')).map((s) => s.trim()).filter(Boolean))
  .pipe(z.array(z.string().max(80, 'Team names are at most 80 characters')).max(20, 'At most 20 teams'));

export const pilotQuery = z.object({
  teams: teamList.optional(),
  before: isoDate.optional(),
  after: isoDate.optional(),
});

export const listAnomaliesQuery = z.object({
  status: z.enum(ANOMALY_STATUSES).optional(),
  type: z.enum(ANOMALY_TYPES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(300).optional(),
  /** refresh=false skips running the rules first (they run nightly too). */
  refresh: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
});

export const idParams = z.object({ id: z.uuid('Invalid id') });

/** { checked: true } (or the web app's { status: 'CHECKED' }). */
export const anomalyPatchBody = z
  .union([z.strictObject({ checked: z.boolean() }), z.strictObject({ status: z.enum(ANOMALY_STATUSES) })], {
    error: 'Send { "checked": true } or { "checked": false }',
  })
  .transform((b) => ({ checked: 'checked' in b ? b.checked : b.status === 'CHECKED' }));

export const alertPatchBody = z
  .strictObject({
    key: z.enum(ALERT_KEYS, 'Unknown alert'),
    on: z.boolean().optional(),
    /** The web app's name for "on". */
    enabled: z.boolean().optional(),
    recipientsRoles: z.array(z.enum(ROLES, 'Unknown role')).min(1, 'Choose at least one role').max(ROLES.length).optional(),
  })
  .refine((b) => b.on !== undefined || b.enabled !== undefined || b.recipientsRoles !== undefined, {
    message: 'Send "on" or "recipientsRoles"',
    path: ['on'],
  })
  .refine((b) => b.on === undefined || b.enabled === undefined || b.on === b.enabled, {
    message: '"on" and "enabled" disagree',
    path: ['enabled'],
  })
  .transform((b) => ({ key: b.key, on: b.on ?? b.enabled, recipientsRoles: b.recipientsRoles }));

export const preferenceBody = z.strictObject({ delivery: z.enum(DELIVERY_MODES, 'Choose INSTANT or DAILY_DIGEST') });

export const listReportsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(300).optional(),
});

export const newReportBody = z.strictObject({
  name: z.string().trim().min(1, 'Give the report a name').max(120, 'At most 120 characters'),
  what: z.enum(REPORT_WHAT, 'Choose what the report shows'),
  cron: z
    .string()
    .trim()
    .min(1, 'Choose when it is sent')
    .max(100)
    .superRefine((v, ctx) => {
      const problem = cronProblem(v);
      if (problem) ctx.addIssue({ code: 'custom', message: problem });
    }),
  recipients: z
    .array(z.email('Check the email addresses').max(254), 'Send a list of email addresses')
    .min(1, 'Add at least one person')
    .max(20, 'At most 20 people'),
  format: z.enum(REPORT_FORMATS, 'Choose PDF, EXCEL or EMAIL'),
});

export const noBody = z.strictObject({});

export type PilotQueryInput = z.infer<typeof pilotQuery>;
export type NewReportBody = z.infer<typeof newReportBody>;
