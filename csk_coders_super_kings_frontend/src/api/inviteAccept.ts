import type { Membership, Role, User } from './auth';
import { api } from './api';
import { normalizeMemberships } from './normalize';
import { session } from '@/lib/session';

/** GET /api/invites/:token. The backend sends this and nothing else about the company. */
export type InviteStatus = 'VALID' | 'EXPIRED' | 'ACCEPTED' | 'REVOKED';

export interface InvitePreview {
  companyName: string;
  logoUrl: string | null;
  inviterName: string;
  role: Role;
  email: string;
  status: InviteStatus;
  /** An account already exists for the invited email. */
  hasAccount: boolean;
}

/** {} when signed in; name and password when the invite creates the account. */
export interface AcceptInviteBody {
  fullName?: string;
  password?: string;
}

export interface InviteCompany {
  id: string;
  slug: string;
  name: string;
}

export type AcceptInviteResult =
  | {
      kind: 'signedIn';
      company: InviteCompany;
      role: Role;
      session: { accessToken: string; user: User; memberships: Membership[] };
    }
  | { kind: 'existing'; company: InviteCompany; role: Role; user: User; memberships: Membership[] };

/** Error codes the invite endpoints return. */
export const INVITE_ERROR = {
  EXPIRED: 'INVITE_EXPIRED',
  USED: 'INVITE_USED',
  WRONG_ACCOUNT: 'INVITE_WRONG_ACCOUNT',
  SIGN_IN_REQUIRED: 'SIGN_IN_REQUIRED',
  COMPANY_PAUSED: 'COMPANY_PAUSED',
} as const;

/**
 * What POST /accept really sends: 201 with the sign-in body for a new account,
 * 200 with user + memberships for an existing one. Both add company and role.
 */
interface RawAcceptResponse {
  accessToken?: string;
  user: User;
  memberships: Parameters<typeof normalizeMemberships>[0];
  company: InviteCompany;
  role: Role;
}

/**
 * The link is public. Signed out, a 401 here means "sign in first" (SIGN_IN_REQUIRED),
 * not an expired session, so it must not trigger refresh-and-sign-out.
 */
const publicCall = () => ({ skipAuthRetry: session.getAccessToken() === null });

const tokenPath = (token: string) => `/invites/${encodeURIComponent(token)}`;

export const getInvite = (token: string) =>
  api<InvitePreview>(tokenPath(token), { ...publicCall() });

export async function acceptInvite(
  token: string,
  body: AcceptInviteBody = {},
): Promise<AcceptInviteResult> {
  const raw = await api<RawAcceptResponse>(`${tokenPath(token)}/accept`, {
    method: 'POST',
    body,
    ...publicCall(),
  });
  const memberships = normalizeMemberships(raw.memberships);
  if (raw.accessToken) {
    return {
      kind: 'signedIn',
      company: raw.company,
      role: raw.role,
      session: { accessToken: raw.accessToken, user: raw.user, memberships },
    };
  }
  return { kind: 'existing', company: raw.company, role: raw.role, user: raw.user, memberships };
}
