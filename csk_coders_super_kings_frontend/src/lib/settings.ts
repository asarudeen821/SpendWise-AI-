import type { Role } from '@/api/auth';
import type {
  ApprovalChain,
  AuditType,
  Member,
  MemberRole,
  NotificationMode,
} from '@/api/settings';
import { MEMBER_ROLES } from '@/api/settings';
import { MONTHS } from '@/lib/onboardingOptions';

// Company settings: which tabs a role sees, what it may change, and the words on screen.

export const SETTINGS_TABS = [
  { key: 'general', label: 'General' },
  { key: 'members', label: 'Members' },
  { key: 'departments', label: 'Departments & cost centres' },
  { key: 'approvals', label: 'Approval chain' },
  { key: 'notifications', label: 'Notifications' },
  { key: 'audit', label: 'Audit log' },
  { key: 'danger', label: 'Danger zone' },
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number]['key'];

/** Ids that tie each tab to its panel (aria-controls / aria-labelledby). */
export const tabId = (key: SettingsTab) => `settings-tab-${key}`;
export const panelId = (key: SettingsTab) => `settings-panel-${key}`;

/** Owners and admins change settings; everyone else only reads General. */
export const canEditSettings = (role: Role) => role === 'OWNER' || role === 'ADMIN';
/** Finance also reads the audit log. */
export const canSeeAuditLog = (role: Role) => canEditSettings(role) || role === 'FINANCE';

/** The tabs this role sees, in board order. Tabs a role can't use are left out, not greyed. */
export function tabsFor(role: Role): (typeof SETTINGS_TABS)[number][] {
  if (canEditSettings(role)) return [...SETTINGS_TABS];
  return SETTINGS_TABS.filter(
    (t) => t.key === 'general' || (t.key === 'audit' && canSeeAuditLog(role)),
  );
}

/** The tab in ?tab=, if this role may see it; General otherwise. */
export function resolveTab(param: string | null, role: Role): SettingsTab {
  return tabsFor(role).find((t) => t.key === param)?.key ?? 'general';
}

// ---- Financial year ---------------------------------------------------------------------------

/** "April to March" for a year starting in April (4). */
export function financialYearLabel(startMonth: number): string {
  const start = MONTHS[(startMonth - 1 + 12) % 12];
  const end = MONTHS[(startMonth + 10) % 12];
  return `${start} to ${end}`;
}

// ---- Members ----------------------------------------------------------------------------------

export const MEMBER_ROLE_LABEL: Record<MemberRole, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  APP_OWNER: 'App owner',
  FINANCE: 'Finance',
  PROCUREMENT: 'Procurement',
  VIEWER: 'Viewer',
};

/** Active owners. The last one can't be removed or given another role. */
export const ownerCount = (members: readonly Member[]) =>
  members.filter((m) => m.role === 'OWNER' && m.status === 'ACTIVE').length;

export const isLastOwner = (member: Member, members: readonly Member[]) =>
  member.role === 'OWNER' && member.status === 'ACTIVE' && ownerCount(members) === 1;

/**
 * What the signed-in user may do to one row, and if nothing, why (shown instead of the controls).
 * Only owners manage owners; nobody changes their own role here (they leave from Your profile).
 */
export type MemberAccess =
  { kind: 'edit'; roles: readonly MemberRole[] } | { kind: 'locked'; reason: string };

export function memberAccess(
  viewer: Role,
  member: Member,
  members: readonly Member[],
): MemberAccess {
  if (!canEditSettings(viewer))
    return { kind: 'locked', reason: 'Only owners and admins can change this' };
  if (member.isYou) return { kind: 'locked', reason: "That's you. Leave from Your profile." };
  if (isLastOwner(member, members)) {
    return {
      kind: 'locked',
      reason: "The last owner can't be removed. Make someone else an owner first.",
    };
  }
  if (member.role === 'OWNER' && viewer !== 'OWNER') {
    return { kind: 'locked', reason: 'Only an owner can change another owner' };
  }
  const roles = viewer === 'OWNER' ? MEMBER_ROLES : MEMBER_ROLES.filter((r) => r !== 'OWNER');
  return { kind: 'edit', roles };
}

/** How long an invite link works. After that the invite shows as expired until it is resent. */
export const INVITE_VALID_DAYS = 7;

export function isInviteExpired(member: Member, now: Date = new Date()): boolean {
  if (member.status !== 'INVITED' || !member.invitedAt) return false;
  const sent = new Date(member.invitedAt).getTime();
  return Number.isFinite(sent) && now.getTime() - sent > INVITE_VALID_DAYS * 24 * 60 * 60 * 1000;
}

/** Splits pasted text ("a@x.com, b@x.com; c@x.com") into trimmed, lower-case emails, no repeats. */
export function splitEmails(text: string): string[] {
  const seen = new Set<string>();
  for (const part of text.split(/[\s,;]+/)) {
    const email = part.trim().replace(/^<|>$/g, '').toLowerCase();
    if (email) seen.add(email);
  }
  return [...seen];
}

// ---- Approval chain ---------------------------------------------------------------------------

export const APPROVAL_STEPS = [
  {
    key: 'appOwner',
    label: 'App owner',
    description: 'The person who owns the app checks the change first.',
  },
  {
    key: 'finance',
    label: 'Finance',
    description: 'Finance confirms the money side: budget, savings and who pays.',
  },
  {
    key: 'procurement',
    label: 'Procurement',
    description: 'Procurement gives the final approval and updates the contract.',
  },
] as const satisfies readonly { key: keyof ApprovalChain; label: string; description: string }[];

/** "Raised → App owner → Finance → Applied": the steps a change goes through, in order. */
export const approvalPreview = (chain: ApprovalChain): string[] => [
  'Raised',
  ...APPROVAL_STEPS.filter((s) => chain[s.key]).map((s) => s.label),
  'Applied',
];

// ---- Notifications ----------------------------------------------------------------------------

export const NOTIFICATION_OPTIONS = [
  {
    value: 'INSTANT',
    label: 'Instant',
    description: 'An email and an in-app alert as soon as something needs someone.',
  },
  {
    value: 'DAILY_9AM',
    label: 'Daily summary at 9 am',
    description: "One email each morning at 9 am in the company's time zone, with everything new.",
  },
  {
    value: 'IN_APP',
    label: 'In app only',
    description: 'No emails. Everything shows under the bell in SpendWise.',
  },
] as const satisfies readonly { value: NotificationMode; label: string; description: string }[];

export const notificationLabel = (value: NotificationMode) =>
  NOTIFICATION_OPTIONS.find((o) => o.value === value)?.label ?? value;

// ---- Audit log --------------------------------------------------------------------------------

/** Filter chips, in board order. The key is what ?type= holds. */
export const AUDIT_FILTERS = [
  { key: 'all', label: 'All', type: null, empty: 'Nothing recorded yet' },
  { key: 'approvals', label: 'Approvals', type: 'APPROVAL', empty: 'No approvals yet' },
  { key: 'execution', label: 'Execution', type: 'EXECUTION', empty: 'No changes applied yet' },
  { key: 'settings', label: 'Settings', type: 'SETTINGS', empty: 'No settings changes yet' },
  { key: 'sign-ins', label: 'Sign-ins', type: 'SIGN_IN', empty: 'No sign-ins yet' },
] as const satisfies readonly {
  key: string;
  label: string;
  type: AuditType | null;
  /** Shown when the filter has no entries. */
  empty: string;
}[];
export type AuditFilterKey = (typeof AUDIT_FILTERS)[number]['key'];

export const resolveAuditFilter = (param: string | null) =>
  AUDIT_FILTERS.find((f) => f.key === param) ?? AUDIT_FILTERS[0];

export const AUDIT_TYPE_LABEL: Record<AuditType, string> = {
  APPROVAL: 'Approval',
  EXECUTION: 'Execution',
  SETTINGS: 'Settings',
  SIGN_IN: 'Sign-in',
  OTHER: 'Other',
};

const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** "7 Dec 2026, 10:42" */
export function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : `${dateFormat.format(date)}, ${timeFormat.format(date)}`;
}
