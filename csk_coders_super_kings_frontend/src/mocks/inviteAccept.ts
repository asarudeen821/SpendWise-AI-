import { delay, http, HttpResponse } from 'msw';
import type { Membership } from '@/api/auth';
import { env } from '@/lib/env';
import { mockAccounts } from './data';
import {
  findInvite,
  markAccepted,
  MOCK_INVITE_TOKENS,
  rememberCreated,
  rememberMemberships,
} from './inviteAcceptData';

/**
 * GET /api/invites/:token and POST /api/invites/:token/accept, answering exactly like
 * routes/inviteAccept.ts + services/inviteAccept.service.ts (errors as { error: { code, message, fields? } }).
 */
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

const fail = (status: number, code: string, message: string, fields?: Record<string, string>) =>
  HttpResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status });

const wait = () => delay(env.isTest ? 0 : 400);

/** The backend's validate() on the token, then authLimiter, then the lookup. */
function guard(token: string) {
  if (!TOKEN.test(token)) {
    return fail(400, 'VALIDATION_ERROR', 'Validation failed', { token: 'Invalid invitation link' });
  }
  if (token === MOCK_INVITE_TOKENS.rateLimited) return fail(429, 'RATE_LIMITED', 'Too many tries');
  if (!findInvite(token)) return fail(404, 'NOT_FOUND', 'This invitation was not found');
  return null;
}

/** Mock access tokens are "mock-access.<base64 email>.<time>" (see handlers.ts). */
function bearerEmail(request: Request): string | null | 'invalid' {
  const header = request.headers.get('Authorization');
  if (!header) return null;
  const [prefix, encoded] = header.replace(/^Bearer /, '').split('.');
  if (prefix !== 'mock-access' || !encoded) return 'invalid';
  try {
    const email = atob(encoded);
    return mockAccounts[email] ? email : 'invalid';
  } catch {
    return 'invalid';
  }
}

/** membershipsOf() in auth.service: the backend calls a company a merchant. */
const backendMemberships = (list: Membership[]) =>
  list.map((m) => ({
    merchantId: m.companyId,
    slug: m.slug,
    name: m.name,
    logoUrl: m.logoUrl ?? null,
    role: m.role,
    status: 'ACTIVE' as const,
  }));

type ParsedBody =
  | { ok: true; fullName?: string; password?: string }
  | { ok: false; fields: Record<string, string> };

/** acceptInviteBody: a strict object; both fields optional. */
function parseBody(raw: unknown): ParsedBody {
  const body = (raw ?? {}) as Record<string, unknown>;
  const fields: Record<string, string> = {};
  for (const key of Object.keys(body)) {
    if (key !== 'fullName' && key !== 'password') fields[key] = 'Unrecognized key';
  }
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : undefined;
  const password = typeof body.password === 'string' ? body.password : undefined;
  if (body.fullName !== undefined && (!fullName || fullName.length > 100))
    fields.fullName = 'Enter your full name';
  if (password !== undefined) {
    if (password.length < 8) fields.password = 'Use at least 8 characters';
    else if (!/\d/.test(password)) fields.password = 'Include at least one number';
  }
  return Object.keys(fields).length ? { ok: false, fields } : { ok: true, fullName, password };
}

export const inviteAcceptHandlers = [
  http.get('/api/invites/:token', async ({ params }) => {
    await wait();
    const token = String(params.token);
    const blocked = guard(token);
    if (blocked) return blocked;
    const invite = findInvite(token)!;
    return HttpResponse.json({
      companyName: invite.company.name,
      logoUrl: invite.company.logoUrl,
      inviterName: invite.inviterName,
      role: invite.role,
      email: invite.email,
      status: invite.status,
      hasAccount: Boolean(mockAccounts[invite.email]),
    });
  }),

  http.post('/api/invites/:token/accept', async ({ params, request }) => {
    await wait();
    const token = String(params.token);
    if (!TOKEN.test(token)) return guard(token)!;
    if (token === MOCK_INVITE_TOKENS.rateLimited) return guard(token)!;

    // optionalAuth: a Bearer token, when sent, must be valid
    const signedInAs = bearerEmail(request);
    if (signedInAs === 'invalid') return fail(401, 'UNAUTHORIZED', 'Not signed in');

    const input = parseBody(await request.json().catch(() => ({})));
    if (!input.ok) return fail(400, 'VALIDATION_ERROR', 'Validation failed', input.fields);

    const invite = findInvite(token);
    if (!invite) return fail(404, 'NOT_FOUND', 'This invitation was not found');
    if (invite.status === 'ACCEPTED')
      return fail(422, 'INVITE_USED', 'This invitation has already been used');
    if (invite.status === 'EXPIRED' || invite.status === 'REVOKED') {
      return fail(422, 'INVITE_EXPIRED', 'This invitation has expired');
    }
    if (invite.company.paused) return fail(422, 'COMPANY_PAUSED', 'This company is paused');

    const existing = mockAccounts[invite.email];
    let created = false;
    if (signedInAs) {
      if (signedInAs.toLowerCase() !== invite.email) {
        return fail(
          403,
          'INVITE_WRONG_ACCOUNT',
          `This invite is for ${invite.email}. Sign out and use that account.`,
        );
      }
      if (!existing) return fail(401, 'UNAUTHORIZED', 'Not signed in');
    } else if (existing) {
      return fail(401, 'SIGN_IN_REQUIRED', 'Sign in to accept this invitation');
    } else {
      const fields: Record<string, string> = {};
      if (!input.fullName) fields.fullName = 'Enter your full name';
      if (!input.password) fields.password = 'Choose a password';
      if (Object.keys(fields).length)
        return fail(400, 'VALIDATION_ERROR', 'Validation failed', fields);
      if (input.password!.toLowerCase() === invite.email) {
        return fail(400, 'VALIDATION_ERROR', 'Validation failed', {
          password: 'Password must not be your email',
        });
      }
      mockAccounts[invite.email] = {
        user: { id: `u_${invite.email.split('@')[0]}`, name: input.fullName!, email: invite.email },
        memberships: [],
      };
      rememberCreated(invite.email);
      created = true;
    }

    const account = mockAccounts[invite.email]!;
    if (!created) rememberMemberships(invite.email);
    let membership = account.memberships.find((m) => m.companyId === invite.company.id);
    if (!membership) {
      membership = {
        companyId: invite.company.id,
        slug: invite.company.slug,
        name: invite.company.name,
        role: invite.role,
      };
      account.memberships = [...account.memberships, membership];
    }
    markAccepted(token);

    const company = { id: invite.company.id, slug: invite.company.slug, name: invite.company.name };
    const memberships = backendMemberships(account.memberships);
    if (created) {
      return HttpResponse.json(
        {
          accessToken: `mock-access.${btoa(invite.email)}.${Date.now()}`,
          user: account.user,
          memberships,
          company,
          role: membership.role,
        },
        { status: 201 },
      );
    }
    return HttpResponse.json({ user: account.user, memberships, company, role: membership.role });
  }),
];
