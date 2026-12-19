import type { Membership, User } from '@/api/auth';

// Sample accounts for local development and tests. Any password except "wrong" works.
export const MOCK_WRONG_PASSWORD = 'wrong';
export const MOCK_MAX_FAILURES = 5;

// Two-step check: the code from the design board, and one backup code
export const MOCK_2FA_CODE = '482913';
export const MOCK_BACKUP_CODE = 'ABCD-2345';
export const MOCK_CHALLENGE_TTL_MS = 5 * 60 * 1000;

// Sign up: the code "emailed" to every new account, and how long it lasts
export const MOCK_EMAIL_CODE = '246810';
export const MOCK_SIGNUP_TTL_MS = 10 * 60 * 1000;
export const MOCK_RESEND_AFTER_SEC = 30;

// Forgot password: this token always counts as an expired link (try /forgot-password?token=expired)
export const MOCK_EXPIRED_RESET_TOKEN = 'expired';

// Named and roled as on the design boards ("Acme Corp · Admin") and in the backend seed
const acme: Membership = { companyId: 'c_acme', slug: 'acme', name: 'Acme Corp', role: 'ADMIN' };
const zenith: Membership = {
  companyId: 'c_zenith',
  slug: 'zenith',
  name: 'Zenith Foods',
  role: 'FINANCE',
};
const nova: Membership = {
  companyId: 'c_nova',
  slug: 'nova',
  name: 'Nova Retail',
  role: 'ADMIN',
};
const orbit: Membership = {
  companyId: 'c_orbit',
  slug: 'orbit',
  name: 'Orbit Logistics',
  role: 'VIEWER',
};

/** A company that has signed up but not finished setup (onboarding starts at step 1). */
const acmeNew: Membership = {
  companyId: 'c_acme_corp',
  slug: 'acme-corp',
  name: 'Acme Corp',
  role: 'OWNER',
};

interface MockAccount {
  user: User;
  memberships: Membership[];
  requires2fa?: boolean;
}

export const mockAccounts: Record<string, MockAccount> = {
  'dev@consultant.app': {
    user: { id: 'u_dev', name: 'Dev Kumar', email: 'dev@consultant.app' },
    // Company picker design board: Admin in Acme Corp and Nova Retail
    memberships: [{ ...acme, role: 'ADMIN' }, nova],
  },
  'solo@consultant.app': {
    user: { id: 'u_solo', name: 'Sana Pillai', email: 'solo@consultant.app' },
    memberships: [acme],
  },
  'multi@consultant.app': {
    user: { id: 'u_multi', name: 'Meera Shah', email: 'multi@consultant.app' },
    memberships: [acme, nova, zenith, orbit],
  },
  'setup@consultant.app': {
    user: { id: 'u_setup', name: 'Priya Menon', email: 'setup@consultant.app' },
    memberships: [acmeNew],
  },
  'finance@consultant.app': {
    user: { id: 'u_kavya', name: 'Kavya Lakshmi', email: 'finance@consultant.app' },
    memberships: [{ ...acme, role: 'FINANCE' }],
  },
  'new@consultant.app': {
    user: { id: 'u_new', name: 'Nikhil Rao', email: 'new@consultant.app' },
    memberships: [],
  },
  '2fa@consultant.app': {
    user: { id: 'u_2fa', name: 'Tara Iyer', email: '2fa@consultant.app' },
    memberships: [acme],
    requires2fa: true,
  },
  // SpendWise staff: opens the staff console at /platform; a member of no company
  'staff@spendwise.example': {
    user: {
      id: 'u_staff',
      name: 'Ravi Staff',
      email: 'staff@spendwise.example',
      isPlatformAdmin: true,
    },
    memberships: [],
  },
};

/** What /api/me/memberships adds to each membership. Acme and Nova numbers are from the board. */
export interface MockCompanyStats {
  status: 'ACTIVE' | 'SUSPENDED';
  appCount: number;
  savingsFoundInr: number;
  pendingForYou: number;
  /** Starting "last opened" time; opening a company updates it. */
  lastOpenedAt: string | null;
}

export const mockCompanyStats: Record<string, MockCompanyStats> = {
  c_acme: {
    status: 'ACTIVE',
    appCount: 86,
    savingsFoundInr: 38_60_000,
    pendingForYou: 3,
    lastOpenedAt: '2026-12-02T09:14:00Z',
  },
  c_nova: {
    status: 'ACTIVE',
    appCount: 24,
    savingsFoundInr: 4_20_000,
    pendingForYou: 0,
    lastOpenedAt: '2026-11-20T15:02:00Z',
  },
  c_zenith: {
    status: 'ACTIVE',
    appCount: 41,
    savingsFoundInr: 12_75_000,
    pendingForYou: 1,
    lastOpenedAt: '2026-11-28T11:30:00Z',
  },
  c_orbit: {
    status: 'SUSPENDED',
    appCount: 17,
    savingsFoundInr: 0,
    pendingForYou: 0,
    lastOpenedAt: null,
  },
};

/** Default stats for companies created by sign-up. */
export const NEW_COMPANY_STATS: MockCompanyStats = {
  status: 'ACTIVE',
  appCount: 0,
  savingsFoundInr: 0,
  pendingForYou: 0,
  lastOpenedAt: null,
};
