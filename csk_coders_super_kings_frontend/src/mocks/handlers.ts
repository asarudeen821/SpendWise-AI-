import { delay, http, HttpResponse } from 'msw';
import { env } from '@/lib/env';
import { slugify } from '@/lib/slug';
import {
  AUTH_ERROR,
  type LoginRequest,
  type SignUpRequest,
  type Verify2faRequest,
  type VerifyEmailRequest,
} from '@/api/auth';
import {
  MOCK_2FA_CODE,
  MOCK_BACKUP_CODE,
  MOCK_CHALLENGE_TTL_MS,
  MOCK_EMAIL_CODE,
  MOCK_EXPIRED_RESET_TOKEN,
  MOCK_MAX_FAILURES,
  MOCK_RESEND_AFTER_SEC,
  MOCK_SIGNUP_TTL_MS,
  MOCK_WRONG_PASSWORD,
  mockAccounts,
  mockCompanyStats,
  NEW_COMPANY_STATS,
} from './data';
import { assistantHandlers, resetAssistantMock } from './assistant';
import { inviteAcceptHandlers } from './inviteAccept';
import { resetInviteAcceptMock } from './inviteAcceptData';
import { executionHandlers, resetExecutionMock } from './executionData';
import { reportsHandlers, resetReportsMock } from './reportsData';
import { licenceHandlers, resetLicencesMock } from './licencesData';
import { applicationHandlers } from './applications';
import { usageHandlers } from './usage';
import { peopleHandlers } from './people';
import { searchHandlers } from './search';
import { resetPeopleMock } from './peopleData';
import { renewalsHandlers } from './renewals';
import { platformHandlers, readOnlyGuard } from './platform';
import { resetPlatformMock } from './platformData';
import { resetRenewalsMock } from './renewalsData';
import { resetUsageMock } from './usageData';
import { resetApplicationsMock } from './applicationsData';
import {
  addSubscription,
  changeOwner,
  exportSubscriptionsText,
  patchSubscription,
  MOCK_DEPARTMENTS,
  MOCK_OWNERS,
  querySubscriptions,
  resetSubscriptions,
  subscriptionsFor,
} from './subscriptionsData';
import {
  activityFor,
  approvalOf,
  contractFor,
  detailFor,
  reassign,
  resetDetails,
  seatsFor,
  setApproval,
  usageFor,
} from './subscriptionDetailData';
import {
  approvalDetail,
  createFromIdeas,
  decide,
  listApprovals,
  resetApprovals,
  type Viewer,
} from './approvalsData';
import type { ApprovalGroup } from '@/api/approvals';
import { queryIdeas, resetIdeas, sendIdeas, setStatus } from './recommendationsData';
import {
  attachFileMock,
  contractListFor,
  createContractMock,
  fileLinkMock,
  mockPdf,
  resetContractsMock,
} from './contractsData';
import type { NewContract } from '@/api/contracts';
import type { IdeaType } from '@/api/recommendations';
import type { SeatFilter } from '@/api/subscriptionDetail';
import type { NewSubscription } from '@/api/subscriptions';
import { manualHandlers, resetManualMock } from './manualData';
import { integrationsHandlers, resetIntegrationsMock } from './integrationsData';
import { onboardingHandlers, onboardingSummaryFor, resetOnboardingMock } from './onboarding';
import { profileHandlers, resetProfileMock } from './profileData';
import { resetSettingsMock, settingsHandlers } from './settingsData';
import {
  mergeVendorMock,
  resetVendorsMock,
  updateVendorMock,
  vendorBriefFor,
  vendorDetailFor,
  vendorListFor,
} from './vendorsData';
import type { VendorUpdate } from '@/api/vendors';
import { nextStepsFor, notificationsFor, summaryFor } from './dashboardData';
import { SUPPORT_TOPIC_VALUES, type HelpArticleType } from '@/api/help';
import { mockHelpArticles, searchMockHelp } from './helpData';
import type { SaveFromJob } from '@/api/contractReader';
import { contractReaderHandlers, saveFromJobResponse } from './contractReader';
import { resetContractReaderMock } from './contractReaderData';

/** Support tickets: numbers start where the API's sequence does; send times per user for the limit. */
const FIRST_TICKET_NO = 10423;
let ticketSeq = FIRST_TICKET_NO - 1;
const ticketTimes = new Map<string, number[]>();

/** The backend's error shape: { error: { code, message, fields? } }. */
const apiError = (status: number, code: string, message: string, fields?: Record<string, string>) =>
  HttpResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status });

/*
 * Mock /api/auth/*. Same URLs, shapes and error codes the real backend must return.
 * The refresh "cookie" is imitated with web storage: localStorage when "Keep me
 * signed in" is ticked, sessionStorage when not — like a persistent vs session cookie.
 */
const REFRESH_KEY = 'msw.refreshEmail';
const TRUSTED_KEY = 'msw.trustedDevices';
const failures = new Map<string, number>();

/** Open 2FA challenges: who is signing in, and the "remember me" choice from Sign in. */
interface MockChallenge {
  email: string;
  remember: boolean;
  createdAt: number;
  failures: number;
}
/** Notification ids marked read, per company (the X-Merchant-Id header). */
const readNotifications = new Map<string, Set<string>>();
const companyOf = (request: Request) => request.headers.get('X-Merchant-Id');
const readSet = (companyId: string | null) => {
  const key = companyId ?? '';
  if (!readNotifications.has(key)) {
    readNotifications.set(
      key,
      new Set(
        notificationsFor(companyId)
          .filter((n) => n.read)
          .map((n) => n.id),
      ),
    );
  }
  return readNotifications.get(key)!;
};

const challenges = new Map<string, MockChallenge>();

/** Sign-ups waiting for their email code. */
interface MockSignup {
  request: SignUpRequest;
  createdAt: number;
  failures: number;
}
const signups = new Map<string, MockSignup>();
/** Accounts created by sign-up, removed again by resetMockDb. */
const createdEmails = new Set<string>();
let signupSeq = 0;

function uniqueSlug(name: string): string {
  const taken = new Set(
    Object.values(mockAccounts).flatMap((account) => account.memberships.map((m) => m.slug)),
  );
  const base = slugify(name) || 'company';
  let slug = base;
  for (let n = 2; taken.has(slug); n += 1) slug = `${base}-${n}`;
  return slug;
}

const errorJson = (status: number, code: string, message: string) =>
  HttpResponse.json({ code, message }, { status });

function isTrusted(email: string): boolean {
  return (localStorage.getItem(TRUSTED_KEY) ?? '').split(',').includes(email);
}

function trustDevice(email: string) {
  const list = (localStorage.getItem(TRUSTED_KEY) ?? '').split(',').filter(Boolean);
  if (!list.includes(email)) localStorage.setItem(TRUSTED_KEY, [...list, email].join(','));
}

const normaliseBackup = (code: string) => code.replace(/[\s-]/g, '').toUpperCase();

const tokenFor = (email: string) => `mock-access.${btoa(email)}.${Date.now()}`;

/** The signed-in email, read back out of a mock access token. */
function emailFromRequest(request: Request): string | null {
  const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  const [prefix, encoded] = token.split('.');
  if (prefix !== 'mock-access' || !encoded) return null;
  try {
    const email = atob(encoded);
    return mockAccounts[email] ? email : null;
  } catch {
    return null;
  }
}

/** Who is asking: their role in the company they are working in. */
function viewerOf(request: Request): Viewer {
  const email = emailFromRequest(request);
  const account = email ? mockAccounts[email] : undefined;
  const role =
    account?.memberships.find((m) => m.companyId === companyOf(request))?.role ?? 'VIEWER';
  return {
    role,
    userId: account?.user.id ?? '',
    name: account ? shortName(account.user.name) : 'Someone',
  };
}

/** "Kavya Lakshmi" → "Kavya L." */
const shortName = (full: string) => {
  const [first = '', ...rest] = full.trim().split(/\s+/);
  const last = rest[rest.length - 1];
  return last ? `${first} ${last.charAt(0)}.` : first;
};

/** "Last opened" times set by PATCH /api/me, per person and company. */
const lastOpened = new Map<string, string>();

/**
 * Try the picker's states in the browser with ?scenario= on the page URL:
 * one | none | paused | error | slow. Tests use server.use() instead.
 */
function pickerScenario(): string | null {
  return new URLSearchParams(globalThis.location?.search ?? '').get('scenario');
}

function readRefresh(): string | null {
  return localStorage.getItem(REFRESH_KEY) ?? sessionStorage.getItem(REFRESH_KEY);
}

function writeRefresh(email: string, remember: boolean) {
  clearRefresh();
  (remember ? localStorage : sessionStorage).setItem(REFRESH_KEY, email);
}

function clearRefresh() {
  localStorage.removeItem(REFRESH_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
}

/** Reset mock state between tests. */
export function resetMockDb() {
  failures.clear();
  readNotifications.clear();
  resetSubscriptions();
  resetDetails();
  resetIdeas();
  resetLicencesMock();
  resetExecutionMock();
  resetReportsMock();
  resetApprovals();
  challenges.clear();
  signups.clear();
  createdEmails.forEach((email) => delete mockAccounts[email]);
  createdEmails.clear();
  lastOpened.clear();
  resetOnboardingMock();
  resetIntegrationsMock();
  resetManualMock();
  resetVendorsMock();
  resetContractsMock();
  resetContractReaderMock();
  resetApplicationsMock();
  resetUsageMock();
  resetPeopleMock();
  resetRenewalsMock();
  resetPlatformMock();
  resetProfileMock();
  resetSettingsMock();
  clearRefresh();
  localStorage.removeItem(TRUSTED_KEY);
  resetAssistantMock();
  resetInviteAcceptMock();
  ticketSeq = FIRST_TICKET_NO - 1;
  ticketTimes.clear();
}

/*
 * Vendors screen. Same URLs and shapes as the backend; ?scenario=vendors-error on the page URL
 * shows the error state, ?scenario=vendors-slow the skeletons.
 */
const notFoundVendor = () => errorJson(404, 'NOT_FOUND', 'Vendor not found');
const vendorDelay = async () => {
  if (pickerScenario() === 'vendors-slow') await delay(4000);
  else await delay(env.isTest ? 0 : 400);
};

const vendorHandlers = [
  http.get('/api/vendors', async ({ request }) => {
    await vendorDelay();
    if (pickerScenario() === 'vendors-error')
      return errorJson(500, 'SERVER_ERROR', 'Something went wrong');
    const search = new URL(request.url).searchParams.get('search') ?? '';
    return HttpResponse.json(vendorListFor(companyOf(request), search));
  }),

  http.get('/api/vendors/:id', async ({ request, params }) => {
    await vendorDelay();
    const detail = vendorDetailFor(companyOf(request), String(params.id));
    return detail ? HttpResponse.json(detail) : notFoundVendor();
  }),

  http.get('/api/vendors/:id/brief', async ({ request, params }) => {
    await delay(env.isTest ? 0 : 900); // an AI call takes a moment
    const brief = vendorBriefFor(companyOf(request), String(params.id));
    return brief ? HttpResponse.json(brief) : notFoundVendor();
  }),

  http.post('/api/vendors/:id/brief/refresh', async ({ request, params }) => {
    await delay(env.isTest ? 0 : 900);
    const brief = vendorBriefFor(companyOf(request), String(params.id));
    return brief ? HttpResponse.json(brief) : notFoundVendor();
  }),

  http.patch('/api/vendors/:id', async ({ request, params }) => {
    await vendorDelay();
    const body = (await request.json()) as VendorUpdate;
    if (body.accountManager && !body.accountManager.name.trim()) {
      return HttpResponse.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Validation failed',
            fields: { 'accountManager.name': 'Name is required' },
          },
        },
        { status: 400 },
      );
    }
    const saved = updateVendorMock(companyOf(request), String(params.id), body);
    return saved ? HttpResponse.json(saved) : notFoundVendor();
  }),

  http.post('/api/vendors/:id/merge', async ({ request, params }) => {
    await vendorDelay();
    const { intoVendorId } = (await request.json()) as { intoVendorId?: string };
    if (!intoVendorId) return errorJson(400, 'VALIDATION_ERROR', 'Choose the vendor to merge into');
    if (intoVendorId === params.id)
      return errorJson(422, 'SAME_VENDOR', 'Choose a different vendor to merge into');
    const result = mergeVendorMock(companyOf(request), String(params.id), intoVendorId);
    return result ? HttpResponse.json(result) : notFoundVendor();
  }),
];

/*
 * Contracts screen (the list itself is in the shared GET /api/contracts handler below, which also
 * serves the app page). Same URLs and shapes as the backend.
 */
const contractDelay = async () => {
  if (pickerScenario() === 'contracts-slow') await delay(4000);
  else await delay(env.isTest ? 0 : 400);
};
const notFoundContract = () => errorJson(404, 'NOT_FOUND', 'Contract not found');

const contractHandlers = [
  http.post('/api/contracts', async ({ request }) => {
    await contractDelay();
    const raw = (await request.json()) as NewContract | SaveFromJob;
    // Read a contract with AI saves through the same route, with { jobId, subscriptionId, fields }.
    if ('jobId' in raw) return saveFromJobResponse(request, raw);
    const body = raw;
    if (!body.endDate || !body.startDate || body.endDate <= body.startDate) {
      return HttpResponse.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Validation failed',
            fields: { endDate: 'End date must be after the start date' },
          },
        },
        { status: 400 },
      );
    }
    const created = createContractMock(companyOf(request), body);
    return created
      ? HttpResponse.json(created, { status: 201 })
      : errorJson(400, 'VALIDATION_ERROR', 'Choose a vendor from your company');
  }),

  http.post('/api/contracts/:id/file', async ({ request, params }) => {
    await contractDelay();
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File))
      return errorJson(400, 'VALIDATION_ERROR', 'Attach the contract as a PDF');
    const saved = attachFileMock(companyOf(request), String(params.id), file.name);
    return saved ? HttpResponse.json(saved, { status: 201 }) : notFoundContract();
  }),

  http.get('/api/contracts/:id/file', async ({ request, params }) => {
    await delay(env.isTest ? 0 : 200);
    const link = fileLinkMock(companyOf(request), String(params.id));
    if (!link) return notFoundContract();
    if (link === 'missing') return errorJson(404, 'NOT_FOUND', 'This contract has no document yet');
    return HttpResponse.json(link);
  }),

  // The signed link (public, like the backend's).
  http.get(
    '/api/contract-files/:token',
    ({ params }) =>
      new HttpResponse(mockPdf(`Contract ${String(params.token).replace(/^mock\./, '')}`), {
        headers: { 'Content-Type': 'application/pdf' },
      }),
  ),
];

export const handlers = [
  // Staff read-only tokens: every non-GET is refused, like the backend. Must stay first.
  readOnlyGuard,
  ...platformHandlers,
  // Public invite link: GET /api/invites/:token and its accept
  ...inviteAcceptHandlers,
  // Before the subscriptions routes: /subscriptions/missing-prices would otherwise match /subscriptions/:id
  ...manualHandlers,
  ...assistantHandlers,
  ...licenceHandlers,
  ...executionHandlers,
  ...reportsHandlers,
  ...applicationHandlers,
  ...usageHandlers,
  ...peopleHandlers,
  ...renewalsHandlers,
  ...searchHandlers,

  http.post('/api/auth/login', async ({ request }) => {
    await delay(env.isTest ? 0 : 500);
    const { email, password, remember } = (await request.json()) as LoginRequest;
    const key = email.trim().toLowerCase();
    const account = mockAccounts[key];

    if ((failures.get(key) ?? 0) >= MOCK_MAX_FAILURES) {
      return HttpResponse.json(
        { code: AUTH_ERROR.TOO_MANY_ATTEMPTS, message: 'Too many attempts' },
        { status: 429 },
      );
    }

    if (!account || password === MOCK_WRONG_PASSWORD) {
      const count = (failures.get(key) ?? 0) + 1;
      failures.set(key, count);
      return count >= MOCK_MAX_FAILURES
        ? HttpResponse.json(
            { code: AUTH_ERROR.TOO_MANY_ATTEMPTS, message: 'Too many attempts' },
            { status: 429 },
          )
        : HttpResponse.json(
            { code: AUTH_ERROR.INVALID_CREDENTIALS, message: 'Invalid email or password' },
            { status: 401 },
          );
    }

    failures.delete(key);

    if (account.requires2fa && !isTrusted(key)) {
      const challengeId = `ch_${account.user.id}`;
      challenges.set(challengeId, { email: key, remember, createdAt: Date.now(), failures: 0 });
      return HttpResponse.json({ requires2fa: true, challengeId });
    }

    writeRefresh(key, remember);
    return HttpResponse.json({
      requires2fa: false,
      accessToken: tokenFor(key),
      user: account.user,
      memberships: account.memberships,
    });
  }),

  http.post('/api/auth/2fa/verify', async ({ request }) => {
    await delay(env.isTest ? 0 : 500);
    const body = (await request.json()) as Verify2faRequest;
    const challenge = challenges.get(body.challengeId);

    if (!challenge || Date.now() - challenge.createdAt > MOCK_CHALLENGE_TTL_MS) {
      challenges.delete(body.challengeId);
      return HttpResponse.json(
        { code: AUTH_ERROR.CHALLENGE_EXPIRED, message: 'Challenge expired' },
        { status: 410 },
      );
    }

    const ok =
      body.code !== undefined
        ? body.code === MOCK_2FA_CODE
        : normaliseBackup(body.backupCode) === normaliseBackup(MOCK_BACKUP_CODE);

    if (!ok) {
      challenge.failures += 1;
      if (challenge.failures >= MOCK_MAX_FAILURES) {
        challenges.delete(body.challengeId);
        return HttpResponse.json(
          { code: AUTH_ERROR.TOO_MANY_ATTEMPTS, message: 'Too many attempts' },
          { status: 429 },
        );
      }
      return HttpResponse.json(
        { code: AUTH_ERROR.INVALID_CODE, message: 'Invalid code' },
        { status: 400 },
      );
    }

    challenges.delete(body.challengeId);
    const account = mockAccounts[challenge.email]!;
    if (body.trustDevice) trustDevice(challenge.email);
    writeRefresh(challenge.email, challenge.remember);
    return HttpResponse.json({
      accessToken: tokenFor(challenge.email),
      user: account.user,
      memberships: account.memberships,
    });
  }),

  http.post('/api/auth/signup', async ({ request }) => {
    await delay(env.isTest ? 0 : 600);
    const body = (await request.json()) as SignUpRequest;
    const email = body.email.trim().toLowerCase();
    if (mockAccounts[email]) {
      return errorJson(409, AUTH_ERROR.EMAIL_TAKEN, 'An account with this email already exists');
    }
    signupSeq += 1;
    const signupId = `su_${signupSeq}`;
    signups.set(signupId, { request: { ...body, email }, createdAt: Date.now(), failures: 0 });
    return HttpResponse.json(
      { signupId, email, resendAfterSec: MOCK_RESEND_AFTER_SEC },
      { status: 202 },
    );
  }),

  http.post('/api/auth/verify-email', async ({ request }) => {
    await delay(env.isTest ? 0 : 500);
    const { signupId, code } = (await request.json()) as VerifyEmailRequest;
    const signup = signups.get(signupId);

    if (!signup || Date.now() - signup.createdAt > MOCK_SIGNUP_TTL_MS) {
      signups.delete(signupId);
      return errorJson(410, AUTH_ERROR.SIGNUP_EXPIRED, 'Sign-up expired');
    }

    if (code !== MOCK_EMAIL_CODE) {
      signup.failures += 1;
      if (signup.failures >= MOCK_MAX_FAILURES) {
        signups.delete(signupId);
        return errorJson(429, AUTH_ERROR.TOO_MANY_ATTEMPTS, 'Too many attempts');
      }
      return errorJson(400, AUTH_ERROR.INVALID_CODE, 'Invalid code');
    }

    // Create the user and their new company, with them as OWNER
    signups.delete(signupId);
    const { email, fullName, companyName } = signup.request;
    const slug = uniqueSlug(companyName);
    const account = {
      user: { id: `u_${slug}`, name: fullName, email },
      memberships: [{ companyId: `c_${slug}`, slug, name: companyName, role: 'OWNER' as const }],
    };
    mockAccounts[email] = account;
    createdEmails.add(email);
    writeRefresh(email, true);
    return HttpResponse.json({ accessToken: tokenFor(email), ...account });
  }),

  http.post('/api/auth/verify-email/resend', async ({ request }) => {
    await delay(env.isTest ? 0 : 400);
    const { signupId } = (await request.json()) as { signupId: string };
    const signup = signups.get(signupId);
    if (!signup) return errorJson(410, AUTH_ERROR.SIGNUP_EXPIRED, 'Sign-up expired');
    signup.createdAt = Date.now();
    signup.failures = 0;
    return HttpResponse.json({ resendAfterSec: MOCK_RESEND_AFTER_SEC });
  }),

  http.get('/api/me', async ({ request }) => {
    await delay(env.isTest ? 0 : 300);
    const email = emailFromRequest(request);
    if (!email) return errorJson(401, 'UNAUTHORIZED', 'Not signed in');
    return HttpResponse.json(mockAccounts[email]!.user);
  }),

  // The real backend sends merchantId; the client maps it to companyId (api/normalize.ts)
  http.get('/api/me/memberships', async ({ request }) => {
    const scenario = pickerScenario();
    await delay(env.isTest ? 0 : scenario === 'slow' ? 4000 : 500);
    const email = emailFromRequest(request);
    if (!email) return errorJson(401, 'UNAUTHORIZED', 'Not signed in');
    if (scenario === 'error') return errorJson(500, 'SERVER_ERROR', 'Something went wrong');

    let list = mockAccounts[email]!.memberships.map(({ companyId, ...membership }) => {
      const stats = mockCompanyStats[companyId] ?? NEW_COMPANY_STATS;
      return {
        ...membership,
        merchantId: companyId,
        ...stats,
        logoUrl: membership.logoUrl ?? null,
        lastOpenedAt: lastOpened.get(`${email}|${companyId}`) ?? stats.lastOpenedAt,
      };
    });
    if (scenario === 'none') list = [];
    if (scenario === 'one') list = list.slice(0, 1);
    if (scenario === 'paused') list = list.slice(0, 1).map((m) => ({ ...m, status: 'SUSPENDED' }));
    return HttpResponse.json(list);
  }),

  http.patch('/api/me', async ({ request }) => {
    const email = emailFromRequest(request);
    if (!email) return errorJson(401, 'UNAUTHORIZED', 'Not signed in');
    const { lastMerchantId } = (await request.json()) as { lastMerchantId?: string };
    if (lastMerchantId) lastOpened.set(`${email}|${lastMerchantId}`, new Date().toISOString());
    return new HttpResponse(null, { status: 204 });
  }),

  // Always 200, so the answer never shows whether the email has an account
  http.post('/api/auth/forgot', async () => {
    await delay(env.isTest ? 0 : 600);
    return new HttpResponse(null, { status: 200 });
  }),

  // Any token works except an empty one and "expired"
  http.post('/api/auth/reset', async ({ request }) => {
    await delay(env.isTest ? 0 : 600);
    const { token } = (await request.json()) as { token: string; password: string };
    if (!token || token === MOCK_EXPIRED_RESET_TOKEN) {
      return errorJson(410, AUTH_ERROR.RESET_TOKEN_INVALID, 'That link has expired');
    }
    clearRefresh(); // stands in for "signed out on other devices"
    return new HttpResponse(null, { status: 200 });
  }),

  // One summary for the dashboard and onboarding step 4. Data brought in during onboarding wins.
  // Try the error state in the browser with ?scenario=error.
  http.get('/api/dashboard/summary', async ({ request }) => {
    await delay(env.isTest ? 0 : 700);
    if (pickerScenario() === 'error') return errorJson(500, 'SERVER_ERROR', 'Something went wrong');
    const companyId = companyOf(request);
    return HttpResponse.json(onboardingSummaryFor(companyId) ?? summaryFor(companyId));
  }),

  http.get('/api/dashboard/next-steps', async ({ request }) => {
    await delay(env.isTest ? 0 : 500);
    return HttpResponse.json(nextStepsFor(companyOf(request)));
  }),

  http.get('/api/notifications', async ({ request }) => {
    await delay(env.isTest ? 0 : 300);
    const companyId = companyOf(request);
    const p = new URL(request.url).searchParams;
    const limit = Number(p.get('limit') ?? 5);
    const offset = Number(p.get('cursor') ?? 0);
    const category = p.get('category');
    const read = readSet(companyId);
    const all = notificationsFor(companyId).map((n) => ({ ...n, read: read.has(n.id) }));
    const matching = all.filter(
      (n) => (p.get('unread') !== 'true' || !n.read) && (!category || n.category === category),
    );
    const items = matching.slice(offset, offset + limit);
    return HttpResponse.json({
      items,
      unreadCount: all.filter((n) => !n.read).length,
      nextCursor: offset + limit < matching.length ? String(offset + limit) : null,
    });
  }),

  http.post('/api/notifications/:id/read', async ({ request, params }) => {
    readSet(companyOf(request)).add(String(params.id));
    return new HttpResponse(null, { status: 204 });
  }),

  http.post('/api/notifications/read-all', async ({ request }) => {
    await delay(env.isTest ? 0 : 200);
    const companyId = companyOf(request);
    const read = readSet(companyId);
    const ids = notificationsFor(companyId)
      .map((n) => n.id)
      .filter((id) => !read.has(id));
    ids.forEach((id) => read.add(id));
    return HttpResponse.json({ ids });
  }),

  http.post('/api/notifications/unread', async ({ request }) => {
    const { ids } = (await request.json()) as { ids: string[] };
    const read = readSet(companyOf(request));
    ids.forEach((id) => read.delete(id));
    return new HttpResponse(null, { status: 204 });
  }),

  http.get('/api/subscriptions/options', () =>
    HttpResponse.json({
      departments: MOCK_DEPARTMENTS,
      owners: MOCK_OWNERS,
      billingCycles: ['monthly', 'yearly'],
    }),
  ),

  http.get('/api/subscriptions', async ({ request }) => {
    await delay(env.isTest ? 0 : 500);
    const p = new URL(request.url).searchParams;
    return HttpResponse.json(querySubscriptions(subscriptionsFor(companyOf(request)), p));
  }),

  http.get('/api/subscriptions/export.csv', async ({ request }) => {
    await delay(env.isTest ? 0 : 300);
    const p = new URL(request.url).searchParams;
    return new HttpResponse(exportSubscriptionsText(subscriptionsFor(companyOf(request)), p), {
      headers: { 'Content-Type': 'text/csv' },
    });
  }),

  http.post('/api/subscriptions', async ({ request }) => {
    await delay(env.isTest ? 0 : 400);
    // JSON, or multipart (`data` + `file`) when a contract was chosen
    let body: NewSubscription;
    if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
      const form = await request.formData();
      body = JSON.parse(String(form.get('data'))) as NewSubscription;
      const file = form.get('contract');
      if (file instanceof File) body = { ...body, contractFileName: file.name };
    } else {
      body = (await request.json()) as NewSubscription;
    }
    return HttpResponse.json(addSubscription(companyOf(request), body), { status: 201 });
  }),

  http.get('/api/subscriptions/:id', async ({ request, params }) => {
    await delay(env.isTest ? 0 : 500);
    const key = `${companyOf(request)}:${String(params.id)}`;
    const app = subscriptionsFor(companyOf(request)).find((s) => s.id === params.id);
    if (!app) return errorJson(404, 'NOT_FOUND', 'App not found');
    return HttpResponse.json(detailFor(app, approvalOf(key)));
  }),

  // Before /:id, or 'bulk' would be read as a subscription id. Same body as the API: { ids, ownerUserId }
  http.patch('/api/subscriptions/bulk', async ({ request }) => {
    await delay(env.isTest ? 0 : 300);
    const { ids, ownerUserId } = (await request.json()) as {
      ids: string[];
      ownerUserId?: string | null;
    };
    if (!Array.isArray(ids) || ids.length === 0 || ownerUserId === undefined) {
      return errorJson(400, 'VALIDATION_ERROR', 'Choose an owner or a department');
    }
    return HttpResponse.json({ updated: changeOwner(companyOf(request), ids, ownerUserId ?? '') });
  }),

  http.patch('/api/subscriptions/:id', async ({ request, params }) => {
    await delay(env.isTest ? 0 : 300);
    const body = (await request.json()) as Parameters<typeof patchSubscription>[2];
    const found = subscriptionsFor(companyOf(request)).find((s) => s.id === params.id);
    if (!found) return errorJson(404, 'NOT_FOUND', 'Subscription not found');
    if (found.status === 'cancelled') {
      return errorJson(422, 'SUBSCRIPTION_CANCELLED', 'A cancelled subscription cannot be changed');
    }
    return HttpResponse.json(patchSubscription(companyOf(request), String(params.id), body));
  }),

  http.get('/api/subscriptions/:id/usage', async ({ request, params }) => {
    await delay(env.isTest ? 0 : 400);
    const app = subscriptionsFor(companyOf(request)).find((s) => s.id === params.id);
    if (!app) return errorJson(404, 'NOT_FOUND', 'App not found');
    const months = Math.min(
      Math.max(Number(new URL(request.url).searchParams.get('months') ?? 6), 1),
      12,
    );
    return HttpResponse.json(usageFor(app, months));
  }),

  http.get('/api/subscriptions/:id/seats', async ({ request, params }) => {
    await delay(env.isTest ? 0 : 450);
    const app = subscriptionsFor(companyOf(request)).find((s) => s.id === params.id);
    if (!app) return errorJson(404, 'NOT_FOUND', 'App not found');
    const filter = (new URL(request.url).searchParams.get('filter') ?? 'everyone') as SeatFilter;
    return HttpResponse.json(seatsFor(`${companyOf(request)}:${app.id}`, app, filter));
  }),

  http.patch('/api/subscriptions/:id/seats/:seatId', async ({ request, params }) => {
    await delay(env.isTest ? 0 : 300);
    const app = subscriptionsFor(companyOf(request)).find((s) => s.id === params.id);
    const { personId } = (await request.json()) as { personId: string };
    const moved =
      app && reassign(`${companyOf(request)}:${app.id}`, app, String(params.seatId), personId);
    return moved ? HttpResponse.json(moved) : errorJson(404, 'NOT_FOUND', 'Seat not found');
  }),

  http.post('/api/subscriptions/:id/suggestion/send', async ({ request, params }) => {
    await delay(env.isTest ? 0 : 400);
    setApproval(`${companyOf(request)}:${String(params.id)}`, 'PENDING');
    return HttpResponse.json({ approval: 'PENDING' });
  }),

  http.post('/api/subscriptions/:id/suggestion/withdraw', async ({ request, params }) => {
    setApproval(`${companyOf(request)}:${String(params.id)}`, 'NONE');
    return HttpResponse.json({ approval: 'NONE' });
  }),

  http.get('/api/subscriptions/:id/activity', async ({ request, params }) => {
    await delay(env.isTest ? 0 : 300);
    const app = subscriptionsFor(companyOf(request)).find((s) => s.id === params.id);
    return app
      ? HttpResponse.json({ items: activityFor(app) })
      : errorJson(404, 'NOT_FOUND', 'App not found');
  }),

  http.get('/api/contracts', async ({ request }) => {
    const qs = new URL(request.url).searchParams;
    // The app page asks for one subscription's contract (unchanged).
    if (qs.has('subscriptionId')) {
      await delay(env.isTest ? 0 : 300);
      const id = qs.get('subscriptionId');
      const app = subscriptionsFor(companyOf(request)).find((s) => s.id === id);
      return HttpResponse.json({ items: app ? contractFor(app) : [] });
    }
    // The Contracts screen. ?scenario=contracts-error / contracts-slow on the page URL.
    await contractDelay();
    if (pickerScenario() === 'contracts-error')
      return errorJson(500, 'SERVER_ERROR', 'Something went wrong');
    return HttpResponse.json(
      contractListFor(companyOf(request), {
        filter: qs.get('filter'),
        q: qs.get('q') ?? '',
        limit: Math.min(Number(qs.get('limit')) || 25, 100),
        cursor: qs.get('cursor'),
      }),
    );
  }),

  ...contractReaderHandlers,
  ...contractHandlers,

  http.get('/api/recommendations', async ({ request }) => {
    await delay(env.isTest ? 0 : 450);
    const type = (new URL(request.url).searchParams.get('type') ?? undefined) as
      IdeaType | undefined;
    return HttpResponse.json(queryIdeas(companyOf(request), type));
  }),

  http.post('/api/recommendations/:id/dismiss', async ({ request, params }) => {
    await delay(env.isTest ? 0 : 250);
    return setStatus(companyOf(request), String(params.id), 'dismissed')
      ? new HttpResponse(null, { status: 204 })
      : errorJson(404, 'NOT_FOUND', 'Idea not found');
  }),

  http.post('/api/recommendations/:id/restore', async ({ request, params }) => {
    return setStatus(companyOf(request), String(params.id), 'open')
      ? new HttpResponse(null, { status: 204 })
      : errorJson(404, 'NOT_FOUND', 'Idea not found');
  }),

  http.post('/api/approvals', async ({ request }) => {
    await delay(env.isTest ? 0 : 500);
    const { recommendationIds } = (await request.json()) as { recommendationIds: string[] };
    const ideas = sendIdeas(companyOf(request), recommendationIds);
    if (!ideas) return errorJson(409, 'ALREADY_SENT', 'Those ideas were already sent');
    const refs = createFromIdeas(companyOf(request), ideas);
    const approvals = ideas.map((idea, n) => ({
      id: refs[n] ?? '',
      recommendationId: idea.id,
      ownerName: idea.owner?.name ?? 'the owner',
    }));
    return HttpResponse.json({ approvals }, { status: 201 });
  }),

  http.get('/api/approvals', async ({ request }) => {
    await delay(env.isTest ? 0 : 400);
    const group = new URL(request.url).searchParams.get('group') as ApprovalGroup | null;
    return HttpResponse.json(listApprovals(companyOf(request), viewerOf(request), group));
  }),

  http.get('/api/approvals/:id', async ({ request, params }) => {
    await delay(env.isTest ? 0 : 300);
    const found = approvalDetail(companyOf(request), viewerOf(request), String(params.id));
    return found ? HttpResponse.json(found) : errorJson(404, 'NOT_FOUND', 'Approval not found');
  }),

  http.post('/api/approvals/:id/:action', async ({ request, params }) => {
    await delay(env.isTest ? 0 : 450);
    const action = String(params.action);
    if (
      action !== 'approve' &&
      action !== 'request-changes' &&
      action !== 'reject' &&
      action !== 'resubmit'
    ) {
      return errorJson(404, 'NOT_FOUND', 'Unknown action');
    }
    const body = (await request.json().catch(() => ({}))) as {
      note?: string;
      reason?: string;
      changes?: string;
    };
    const result = decide(
      companyOf(request),
      viewerOf(request),
      String(params.id),
      action,
      body.note ?? body.reason ?? body.changes ?? '',
    );
    if ('error' in result) {
      const status = { NOT_FOUND: 404, NOT_YOUR_STEP: 403, NOTE_REQUIRED: 422, WRONG_STATE: 409 }[
        result.error
      ];
      return errorJson(status, result.error, 'That could not be done');
    }
    return HttpResponse.json(result);
  }),

  http.post('/api/auth/refresh', async () => {
    await delay(env.isTest ? 0 : 200);
    const email = readRefresh();
    const account = email ? mockAccounts[email] : undefined;
    if (!email || !account) {
      return HttpResponse.json({ message: 'No session' }, { status: 401 });
    }
    return HttpResponse.json({
      accessToken: tokenFor(email),
      user: account.user,
      memberships: account.memberships,
    });
  }),

  http.post('/api/auth/logout', () => {
    clearRefresh();
    return new HttpResponse(null, { status: 204 });
  }),

  http.post('/api/auth/logout-all', () => {
    clearRefresh();
    return new HttpResponse(null, { status: 204 });
  }),

  ...vendorHandlers,
  // Before the setup mocks: they share POST /api/invites and PATCH /api/merchant
  ...settingsHandlers,
  ...integrationsHandlers,
  ...onboardingHandlers,
  ...profileHandlers,
  // ---------------------------------------------------------------- help & support
  // Same URLs, shapes, rules and errors as the API: { items, nextCursor }, { error: { code, message, fields } }

  http.get('/api/help/articles', async ({ request }) => {
    await delay(env.isTest ? 0 : 200);
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') ?? '').trim();
    const type = url.searchParams.get('type');
    const limit = Number(url.searchParams.get('limit') ?? 25);
    const cursor = url.searchParams.get('cursor');

    const fields: Record<string, string> = {};
    if (q.length > 100) fields.q = 'Keep the search under 100 characters';
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      fields.limit = 'Limit must be 1 to 100';
    if (type !== null && !['guide', 'faq', 'glossary'].includes(type)) fields.type = 'Invalid type';
    let offset = 0;
    if (cursor !== null) {
      offset = Number(cursor);
      if (!Number.isInteger(offset) || offset < 0) fields.cursor = 'Invalid cursor';
    }
    if (Object.keys(fields).length)
      return apiError(400, 'VALIDATION_ERROR', 'Validation failed', fields);

    const all = searchMockHelp(q, type as HelpArticleType | null);
    const next = offset + limit;
    return HttpResponse.json({
      items: all.slice(offset, next),
      nextCursor: next < all.length ? String(next) : null,
    });
  }),

  http.get('/api/help/articles/:slug', async ({ params }) => {
    await delay(env.isTest ? 0 : 150);
    const slug = String(params.slug);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 100) {
      return apiError(400, 'VALIDATION_ERROR', 'Validation failed', { slug: 'Invalid article' });
    }
    const article = mockHelpArticles.find((a) => a.slug === slug);
    if (!article) return apiError(404, 'NOT_FOUND', 'Help article not found');
    return HttpResponse.json(article);
  }),

  http.post('/api/support/tickets', async ({ request }) => {
    await delay(env.isTest ? 0 : 450);

    // 5 per hour per signed-in user; checked before the upload is read, like the API
    const who = request.headers.get('Authorization') ?? 'anonymous';
    const now = Date.now();
    const recent = (ticketTimes.get(who) ?? []).filter((t) => now - t < 60 * 60 * 1000);
    if (recent.length >= 5) {
      return apiError(429, 'RATE_LIMITED', 'Too many support requests. Try again in an hour.');
    }

    const form = await request.formData();
    const topic = String(form.get('topic') ?? '');
    const message = String(form.get('message') ?? '').trim();
    const browser = form.get('browser');
    const shot = form.get('screenshot');

    const fields: Record<string, string> = {};
    if (!(SUPPORT_TOPIC_VALUES as readonly string[]).includes(topic)) {
      fields.topic = `Topic must be one of: ${SUPPORT_TOPIC_VALUES.join(', ')}`;
    }
    if (message.length < 10) fields.message = 'Tell us a little more (at least 10 characters)';
    else if (message.length > 2000) fields.message = 'Keep the message under 2000 characters';
    if (browser !== null) {
      try {
        if (String(browser).length > 1024) throw new Error();
        JSON.parse(String(browser));
      } catch {
        fields.browser = 'Browser info must be JSON, under 1 KB';
      }
    }
    if (shot instanceof File) {
      if (!['image/png', 'image/jpeg'].includes(shot.type))
        fields.screenshot = 'Screenshot must be a PNG or JPG';
      else if (shot.size > 5 * 1024 * 1024)
        fields.screenshot = 'Screenshot must be 5 MB or smaller';
    }
    if (Object.keys(fields).length)
      return apiError(400, 'VALIDATION_ERROR', 'Validation failed', fields);

    recent.push(now);
    ticketTimes.set(who, recent);
    ticketSeq += 1;
    return HttpResponse.json(
      {
        id: crypto.randomUUID(),
        ticketNumber: `SW-${ticketSeq}`,
        topic,
        status: 'OPEN',
        hasScreenshot: shot instanceof File,
        createdAt: new Date().toISOString(),
      },
      { status: 201 },
    );
  }),
];
