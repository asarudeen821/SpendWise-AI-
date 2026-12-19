import { api, apiText } from './api';
import type { Role } from './auth';

/*
 * Company settings (everything except General, which is api/merchant.ts). Every call is for the
 * current company (X-Merchant-Id). Errors use the API shape { error: { code, message, fields? } }.
 */

/** Roles a member of a company can hold (PLATFORM_ADMIN is staff, never a member). */
export const MEMBER_ROLES = [
  'OWNER',
  'ADMIN',
  'APP_OWNER',
  'FINANCE',
  'PROCUREMENT',
  'VIEWER',
] as const satisfies readonly Role[];
export type MemberRole = (typeof MEMBER_ROLES)[number];

// ---- Members --------------------------------------------------------------------------------

export interface Member {
  /** Membership id, or the invite's id while status is INVITED. */
  id: string;
  /** Null until an invite is accepted. */
  name: string | null;
  email: string;
  role: MemberRole;
  status: 'ACTIVE' | 'INVITED';
  /** Null for invites and people who never signed in. */
  lastActiveAt: string | null;
  /** When the (latest) invite was sent; null for people who joined another way. */
  invitedAt: string | null;
  /** The signed-in user's own row. */
  isYou: boolean;
}

export const getMembers = () => api<{ items: Member[] }>('/members');

export const changeMemberRole = (id: string, role: MemberRole) =>
  api<Member>(`/members/${encodeURIComponent(id)}`, { method: 'PATCH', body: { role } });

/** Removes a member, or cancels an invite. */
export const removeMember = (id: string) =>
  api<void>(`/members/${encodeURIComponent(id)}`, { method: 'DELETE' });

/**
 * Sends a pending invite again with a fresh 7-day link. While a member is INVITED, Member.id is the
 * invite's id. The server answers with the invite row, which has every Member field.
 */
export const resendInvite = (id: string) =>
  api<Member>(`/invites/${encodeURIComponent(id)}/resend`, { method: 'POST' });

// ---- Departments ----------------------------------------------------------------------------

export interface Department {
  id: string;
  name: string;
  costCentre: string;
  /** A member of the company (Member.id), or null when nobody is set. */
  headId: string | null;
  headName: string | null;
  /** Worked out by the server from People. */
  people: number;
  /** Rupees per year across the department's apps. */
  yearlySpendInr: number;
}

export interface DepartmentInput {
  name: string;
  costCentre: string;
  headId: string | null;
}

export const getDepartments = () => api<{ items: Department[] }>('/departments');

export const createDepartment = (body: DepartmentInput) =>
  api<Department>('/departments', { method: 'POST', body });

export const updateDepartment = (id: string, body: DepartmentInput) =>
  api<Department>(`/departments/${encodeURIComponent(id)}`, { method: 'PATCH', body });

export const deleteDepartment = (id: string) =>
  api<void>(`/departments/${encodeURIComponent(id)}`, { method: 'DELETE' });

// ---- Approval chain -------------------------------------------------------------------------

/** Who checks a change between "Raised" and "Applied". */
export interface ApprovalChain {
  appOwner: boolean;
  finance: boolean;
  procurement: boolean;
}

export const getApprovalChain = () => api<ApprovalChain>('/approval-chain');

export const saveApprovalChain = (body: ApprovalChain) =>
  api<ApprovalChain>('/approval-chain', { method: 'PUT', body });

// ---- Notifications --------------------------------------------------------------------------

/** The company's notification policy (validators/settings.ts NOTIFICATION_MODES). */
export const NOTIFICATION_MODES = ['INSTANT', 'DAILY_9AM', 'IN_APP'] as const;
export type NotificationMode = (typeof NOTIFICATION_MODES)[number];

export interface NotificationPolicy {
  mode: NotificationMode;
}

export const getNotificationPolicy = () => api<NotificationPolicy>('/merchant/notification-policy');

/** The body is exactly { mode } (a strict object on the server). */
export const saveNotificationPolicy = ({ mode }: NotificationPolicy) =>
  api<NotificationPolicy>('/merchant/notification-policy', { method: 'PUT', body: { mode } });

// ---- Audit log ------------------------------------------------------------------------------

export const AUDIT_TYPES = ['APPROVAL', 'EXECUTION', 'SETTINGS', 'SIGN_IN', 'OTHER'] as const;
export type AuditType = (typeof AUDIT_TYPES)[number];

export interface AuditEntry {
  id: string;
  at: string;
  /** Null when SpendWise did it itself (e.g. a scheduled sync). */
  who: { name: string; email: string } | null;
  what: string;
  /** The thing it was done to, e.g. "Zoom" or "Finance role"; null when there is none. */
  item: string | null;
  type: AuditType;
}

export interface AuditPage {
  items: AuditEntry[];
  nextCursor: string | null;
}

export const AUDIT_PAGE_SIZE = 25;

const auditQuery = (type: AuditType | null, extra: Record<string, string> = {}) => {
  const params = new URLSearchParams(extra);
  if (type) params.set('type', type);
  const text = params.toString();
  return text ? `?${text}` : '';
};

export const getAuditLog = (type: AuditType | null, cursor: string | null) =>
  api<AuditPage>(
    `/audit${auditQuery(type, {
      limit: String(AUDIT_PAGE_SIZE),
      ...(cursor ? { cursor } : {}),
    })}`,
  );

/** Every matching entry as CSV, made by the server (so it covers all pages). */
export const downloadAuditCsv = (type: AuditType | null) =>
  apiText(`/audit/export.csv${auditQuery(type)}`);

// ---- Danger zone ----------------------------------------------------------------------------

export interface RemovedCompany {
  /** Until when support can bring the company back. */
  restoreUntil: string;
}

/** The typed company name goes to the server too, so a stale page can't remove the wrong one. */
export const removeCompany = (confirmName: string) =>
  api<RemovedCompany>('/merchant', { method: 'DELETE', body: { confirmName } });

// ---- Cache keys -----------------------------------------------------------------------------

export const settingsKeys = {
  all: (companyId: string) => ['settings', companyId] as const,
  members: (companyId: string) => ['settings', companyId, 'members'] as const,
  departments: (companyId: string) => ['settings', companyId, 'departments'] as const,
  approvalChain: (companyId: string) => ['settings', companyId, 'approval-chain'] as const,
  notifications: (companyId: string) => ['settings', companyId, 'notifications'] as const,
  audit: (companyId: string) => ['settings', companyId, 'audit'] as const,
  auditOf: (companyId: string, type: AuditType | null) =>
    ['settings', companyId, 'audit', type ?? 'ALL'] as const,
};
