import type { Role } from '@/api/auth';
import { isReadOnlyView } from '@/lib/staffView';

/** How each role is named on screen. */
export const ROLE_LABEL: Record<Role, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  APP_OWNER: 'App owner',
  FINANCE: 'Finance',
  PROCUREMENT: 'Procurement',
  VIEWER: 'Viewer',
  PLATFORM_ADMIN: 'Platform admin',
};

/**
 * Every check below is wrapped: while SpendWise staff view a company read-only (lib/staffView.ts),
 * nobody may act, whatever the role, so every action button stays hidden.
 */
const unlessReadOnly =
  <A extends unknown[]>(check: (...args: A) => boolean) =>
  (...args: A) =>
    !isReadOnlyView() && check(...args);

/** Roles that can approve savings and decide renewals. Others never see those buttons. */
const APPROVERS: readonly Role[] = ['OWNER', 'ADMIN', 'FINANCE', 'PROCUREMENT', 'PLATFORM_ADMIN'];
export const canApprove = unlessReadOnly((role: Role) => APPROVERS.includes(role));

/** Edit a vendor's contact and notes (the API allows OWNER, ADMIN, PROCUREMENT). */
const VENDOR_EDITORS: readonly Role[] = ['OWNER', 'ADMIN', 'PROCUREMENT'];
export const canEditVendor = unlessReadOnly((role: Role) => VENDOR_EDITORS.includes(role));

/** Merge duplicate vendors and ask for a new AI brief (OWNER, ADMIN). */
const COMPANY_ADMINS: readonly Role[] = ['OWNER', 'ADMIN'];
export const canMergeVendors = unlessReadOnly((role: Role) => COMPANY_ADMINS.includes(role));
export const canRefreshBrief = canMergeVendors;
/** Subscriptions: who may add, import and change owners. Viewers and Finance only read. */
export const canAddApp = unlessReadOnly(
  (role: Role) => role === 'OWNER' || role === 'ADMIN' || role === 'PROCUREMENT',
);
/** Connecting systems, syncing, and uploading files. */
export const canManageIntegrations = unlessReadOnly(
  (role: Role) => role === 'OWNER' || role === 'ADMIN',
);

export const canImportApps = unlessReadOnly((role: Role) => role === 'OWNER' || role === 'ADMIN');
/** An app owner may change only the apps they own; the others may change any. */
export const canEditApp = unlessReadOnly(
  (role: Role, ownerId: string | null, userId: string | null) =>
    canAddApp(role) || (role === 'APP_OWNER' && ownerId !== null && ownerId === userId),
);

/** Savings ideas: who may send one for approval or set it aside. Viewers only read; an app owner acts on their own apps. */
export const canActOnIdea = unlessReadOnly(
  (role: Role, ownerId: string | null, userId: string | null) =>
    role === 'OWNER' ||
    role === 'ADMIN' ||
    role === 'FINANCE' ||
    role === 'PROCUREMENT' ||
    role === 'PLATFORM_ADMIN' ||
    (role === 'APP_OWNER' && ownerId !== null && ownerId === userId),
);

/** Licences: give seats to people waiting and raise "reduce" ideas (the API allows OWNER, ADMIN, PROCUREMENT). */
export const canManageLicences = unlessReadOnly(
  (role: Role) => role === 'OWNER' || role === 'ADMIN' || role === 'PROCUREMENT',
);

/** Add contracts and upload their documents (the API allows OWNER, ADMIN, FINANCE, PROCUREMENT). */
const CONTRACT_EDITORS: readonly Role[] = ['OWNER', 'ADMIN', 'FINANCE', 'PROCUREMENT'];
export const canManageContracts = unlessReadOnly((role: Role) => CONTRACT_EDITORS.includes(role));
/** Read a contract with AI: the contract editors and app owners (who may save only to apps they own). */
const CONTRACT_READERS: readonly Role[] = [...CONTRACT_EDITORS, 'APP_OWNER'];
export const canReadContracts = unlessReadOnly((role: Role) => CONTRACT_READERS.includes(role));
/** Applications: approve, block or replace, ask an owner, add an app (the API allows OWNER, ADMIN, PROCUREMENT). */
export const canManageApplications = canEditVendor;

/** Execution: start and finish a task (the person it is given to, or OWNER / ADMIN). */
export const canWorkOnTask = unlessReadOnly(
  (role: Role, assigneeId: string | null, userId: string | null) =>
    role === 'OWNER' || role === 'ADMIN' || (assigneeId !== null && assigneeId === userId),
);
/** Attach proof: the people who check savings, or the person the task is given to. */
export const canAttachProof = unlessReadOnly(
  (role: Role, assigneeId: string | null, userId: string | null) =>
    role === 'OWNER' ||
    role === 'ADMIN' ||
    role === 'FINANCE' ||
    role === 'PROCUREMENT' ||
    (assigneeId !== null && assigneeId === userId),
);
/** Mark a saving as realised (the API allows OWNER, ADMIN, FINANCE). */
export const canVerifyTask = unlessReadOnly(
  (role: Role) => role === 'OWNER' || role === 'ADMIN' || role === 'FINANCE',
);
/** Try a failed task again, or give it to a person (the API allows OWNER, ADMIN, PROCUREMENT). */
export const canArrangeTask = unlessReadOnly(
  (role: Role) => role === 'OWNER' || role === 'ADMIN' || role === 'PROCUREMENT',
);
