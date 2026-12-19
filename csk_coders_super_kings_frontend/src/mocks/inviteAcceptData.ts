import type { Membership, Role } from '@/api/auth';
import type { InviteStatus } from '@/api/inviteAccept';
import { mockAccounts } from './data';

/**
 * Invites behind /invite/:token, one token per state the screen handles. Shapes follow
 * services/inviteAccept.service.ts in the backend.
 */
export interface MockInvite {
  company: { id: string; slug: string; name: string; logoUrl: string | null; paused: boolean };
  inviterName: string;
  role: Role;
  email: string;
  status: InviteStatus;
}

const acme = { id: 'c_acme', slug: 'acme', name: 'Acme Corp', logoUrl: null, paused: false };
const nova = { id: 'c_nova', slug: 'nova', name: 'Nova Retail', logoUrl: null, paused: false };

export const MOCK_INVITE_TOKENS = {
  /** Signed out, no account yet: name + password. */
  newUser: 'new-user-valid-000001',
  /** new@consultant.app has an account: sign in to accept (or Join when signed in as them). */
  existingUser: 'existing-user-valid-01',
  expired: 'expired-invite-000001',
  revoked: 'revoked-invite-000001',
  accepted: 'accepted-invite-00001',
  /** The company is paused: joining fails with 422 COMPANY_PAUSED. */
  paused: 'paused-company-000001',
  /** Every call answers 429. */
  rateLimited: 'rate-limited-00000001',
} as const;

/** Signed in as an account this invite is not for: dev@consultant.app opening the existingUser link. */
export const MOCK_INVITED_EXISTING_EMAIL = 'new@consultant.app';
export const MOCK_INVITED_NEW_EMAIL = 'aarav.new@acme.example';

function seed(): Map<string, MockInvite> {
  return new Map<string, MockInvite>([
    [
      MOCK_INVITE_TOKENS.newUser,
      {
        company: acme,
        inviterName: 'Dev Kumar',
        role: 'FINANCE',
        email: MOCK_INVITED_NEW_EMAIL,
        status: 'VALID',
      },
    ],
    [
      MOCK_INVITE_TOKENS.existingUser,
      {
        company: nova,
        inviterName: 'Dev Kumar',
        role: 'PROCUREMENT',
        email: MOCK_INVITED_EXISTING_EMAIL,
        status: 'VALID',
      },
    ],
    [
      MOCK_INVITE_TOKENS.expired,
      {
        company: acme,
        inviterName: 'Dev Kumar',
        role: 'VIEWER',
        email: 'late@acme.example',
        status: 'EXPIRED',
      },
    ],
    [
      MOCK_INVITE_TOKENS.revoked,
      {
        company: acme,
        inviterName: 'Dev Kumar',
        role: 'ADMIN',
        email: 'gone@acme.example',
        status: 'REVOKED',
      },
    ],
    [
      MOCK_INVITE_TOKENS.accepted,
      {
        company: acme,
        inviterName: 'Dev Kumar',
        role: 'APP_OWNER',
        email: 'done@acme.example',
        status: 'ACCEPTED',
      },
    ],
    [
      MOCK_INVITE_TOKENS.paused,
      {
        company: { ...acme, paused: true },
        inviterName: 'Dev Kumar',
        role: 'FINANCE',
        email: 'paused@acme.example',
        status: 'VALID',
      },
    ],
  ]);
}

let invites = seed();
/** Accounts the invite created, and the memberships of accounts it joined, so reset can undo them. */
const createdEmails = new Set<string>();
const originalMemberships = new Map<string, Membership[]>();

export const findInvite = (token: string) => invites.get(token);

export function markAccepted(token: string) {
  const invite = invites.get(token);
  if (invite) invites.set(token, { ...invite, status: 'ACCEPTED' });
}

export function rememberCreated(email: string) {
  createdEmails.add(email);
}

export function rememberMemberships(email: string) {
  const account = mockAccounts[email];
  if (account && !originalMemberships.has(email))
    originalMemberships.set(email, [...account.memberships]);
}

export function resetInviteAcceptMock() {
  invites = seed();
  createdEmails.forEach((email) => delete mockAccounts[email]);
  createdEmails.clear();
  originalMemberships.forEach((list, email) => {
    const account = mockAccounts[email];
    if (account) account.memberships = list;
  });
  originalMemberships.clear();
}
