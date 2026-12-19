import { z } from 'zod';
import { paginationQuery } from '../lib/pagination';
import { ROLES } from '../models/Membership';
import { updateMerchantBody } from './onboarding';

// strictObject everywhere: a merchantId (or any unknown key) in a body is rejected, never trusted.

export const APPROVAL_ROLES = ['APP_OWNER', 'FINANCE', 'PROCUREMENT'] as const;
export type ApprovalRole = (typeof APPROVAL_ROLES)[number];
export type ApprovalStep = { role: ApprovalRole; on: boolean };
export const NOTIFICATION_MODES = ['INSTANT', 'DAILY_9AM', 'IN_APP'] as const;
export type NotificationMode = (typeof NOTIFICATION_MODES)[number];

// ---------------------------------------------------------------- general

/** An IANA time zone the runtime knows ("Asia/Kolkata"); made-up names are refused. */
export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** PATCH /api/merchant: the same fields as before, plus a real time zone check. */
export const updateGeneralBody = updateMerchantBody.superRefine((v, ctx) => {
  if (v.timeZone !== undefined && !isTimeZone(v.timeZone)) {
    ctx.addIssue({ code: 'custom', path: ['timeZone'], message: 'Choose a valid time zone' });
  }
});
export type UpdateGeneralInput = z.infer<typeof updateGeneralBody>;

export const idParams = z.object({ id: z.uuid('Invalid id') });

// ---------------------------------------------------------------- members

export const changeRoleBody = z.strictObject({
  role: z.enum(ROLES, { error: 'Choose Owner, Admin, App owner, Finance, Procurement or Viewer' }),
});
export type ChangeRoleInput = z.infer<typeof changeRoleBody>;

// ---------------------------------------------------------------- departments

const COST_CENTRE = /^[A-Z0-9][A-Z0-9-]{1,19}$/;

const departmentName = z
  .string('Enter a department name')
  .trim()
  .min(2, 'Use at least 2 characters')
  .max(80, 'Use 80 characters or fewer');

/** Optional; '' or null clears it. Stored upper-case ("eng-01" -> "ENG-01"). */
const costCentre = z
  .union([z.string(), z.null()])
  .transform((v) => (v === null ? null : v.trim().toUpperCase() || null))
  .refine((v) => v === null || COST_CENTRE.test(v), {
    message: 'Use 2 to 20 letters, digits or dashes, starting with a letter or digit',
  });

const headUserId = z.union([z.uuid('Choose a member of this company'), z.null()]);

export const createDepartmentBody = z.strictObject({
  name: departmentName,
  costCentre: costCentre.optional().transform((v) => v ?? null),
  headUserId: headUserId.optional().transform((v) => v ?? null),
});
export type CreateDepartmentInput = z.infer<typeof createDepartmentBody>;

export const updateDepartmentBody = z
  .strictObject({ name: departmentName.optional(), costCentre: costCentre.optional(), headUserId: headUserId.optional() })
  .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field to update' });
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentBody>;

export const listDepartmentsQuery = paginationQuery;

// ---------------------------------------------------------------- approval chain

export const approvalChainBody = z.strictObject({
  steps: z
    .array(z.strictObject({ role: z.enum(APPROVAL_ROLES, { error: 'Use App owner, Finance or Procurement' }), on: z.boolean() }))
    .length(APPROVAL_ROLES.length, `List all ${APPROVAL_ROLES.length} steps: App owner, Finance and Procurement`)
    .refine((steps) => new Set(steps.map((s) => s.role)).size === steps.length, 'Each step can only be listed once'),
});
export type ApprovalChainInput = z.infer<typeof approvalChainBody>;

// ---------------------------------------------------------------- notification policy

export const notificationPolicyBody = z.strictObject({
  mode: z.enum(NOTIFICATION_MODES, { error: 'Choose instant, a daily 9 AM summary, or in-app only' }),
});
export type NotificationPolicyInput = z.infer<typeof notificationPolicyBody>;

// ---------------------------------------------------------------- audit log

export const AUDIT_TYPES = ['APPROVAL', 'EXECUTION', 'SETTINGS', 'SIGN_IN', 'OTHER'] as const;
export type AuditType = (typeof AUDIT_TYPES)[number];

/** A date (YYYY-MM-DD, the whole day in UTC) or a full ISO date-time with an offset. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const when = (edge: 'from' | 'to') =>
  z
    .union([z.iso.date(), z.iso.datetime({ offset: true })], { error: 'Use a date like 2026-04-01' })
    .transform((v) => (DATE_ONLY.test(v) ? new Date(`${v}T${edge === 'from' ? '00:00:00.000' : '23:59:59.999'}Z`) : new Date(v)));

const auditFilters = {
  type: z.enum(AUDIT_TYPES, { error: 'Use APPROVAL, EXECUTION, SETTINGS, SIGN_IN or OTHER' }).optional(),
  from: when('from').optional(),
  to: when('to').optional(),
};
const fromBeforeTo = (v: { from?: Date; to?: Date }) => !v.from || !v.to || v.from <= v.to;

export const auditQuery = paginationQuery
  .extend(auditFilters)
  .refine(fromBeforeTo, { message: 'The start date must be on or before the end date', path: ['from'] });
export type AuditQuery = z.infer<typeof auditQuery>;

export const auditExportQuery = z
  .object(auditFilters)
  .refine(fromBeforeTo, { message: 'The start date must be on or before the end date', path: ['from'] });
export type AuditExportQuery = z.infer<typeof auditExportQuery>;

// ---------------------------------------------------------------- danger zone

export const removeMerchantBody = z.strictObject({
  confirmName: z.string('Type the company name to confirm').min(1, 'Type the company name to confirm').max(200),
});
