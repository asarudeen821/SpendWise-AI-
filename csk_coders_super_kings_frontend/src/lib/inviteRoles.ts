import type { Role } from '@/api/auth';
import { ROLE_LABEL } from './roles';

/**
 * One line under the invite heading saying what the role does. Taken from the onboarding role
 * cards (Finance is the brief's own wording); Owner, Viewer and Platform admin have no card yet.
 */
export const INVITE_ROLE_LINE: Record<Role, string> = {
  OWNER: 'You run the company account and its billing',
  ADMIN: 'You manage people, data and settings',
  APP_OWNER: 'You are first to approve changes to your apps',
  FINANCE: 'You approve savings and see all spend',
  PROCUREMENT: 'You give final approval and update the contract',
  VIEWER: 'You can see spend but not change it',
  PLATFORM_ADMIN: 'You look after SpendWise for every company',
};

export const inviteRoleLabel = (role: Role) => ROLE_LABEL[role];

/** "Acme Corp" → "AC", "nova" → "N". For a company with no logo. */
export function companyInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
}
