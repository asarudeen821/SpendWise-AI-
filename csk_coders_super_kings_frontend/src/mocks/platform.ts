import { delay, http, HttpResponse } from 'msw';
import { PAUSE_REASON_MAX, PAUSE_REASON_MIN, type PlatformCompanyStatus } from '@/api/platform';
import { env } from '@/lib/env';
import { mockAccounts } from './data';
import { findCompany, listCompanies, READ_ONLY_TTL_MS, setCompanyPaused } from './platformData';

/*
 * Staff console. Same URLs, shapes, validation and error codes as the backend
 * (routes/platform.ts): 404 for anyone who isn't staff, 400 { fields }, 409 ALREADY_PAUSED / NOT_PAUSED.
 * ?scenario=platform-error on the page URL shows the error state, ?scenario=platform-slow the skeletons.
 *
 * Read-only tokens look like "mock-staff.<companyId>.<n>". Like the backend, every request that isn't
 * a GET gets 403 READ_ONLY (readOnlyGuard runs before all other handlers).
 */

const STATUSES: PlatformCompanyStatus[] = ['ACTIVE', 'TRIAL', 'PAUSED'];
const PAGE_MAX = 100;
const scenario = () => new URLSearchParams(globalThis.location?.search ?? '').get('scenario');
const wait = async () => {
  if (scenario() === 'platform-slow') await delay(4000);
  else await delay(env.isTest ? 0 : 350);
};

const error = (status: number, code: string, message: string, fields?: Record<string, string>) =>
  HttpResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status });
const notFound = () => error(404, 'NOT_FOUND', 'Not found');

const bearer = (request: Request) =>
  request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';

/** Staff only: the mock access token ("mock-access.<base64 email>") of an account with isPlatformAdmin. */
function isStaff(request: Request): boolean {
  const [prefix, encoded] = bearer(request).split('.');
  if (prefix !== 'mock-access' || !encoded) return false;
  try {
    return mockAccounts[atob(encoded)]?.user.isPlatformAdmin === true;
  } catch {
    return false;
  }
}

export const isReadOnlyToken = (request: Request) => bearer(request).startsWith('mock-staff.');

let tokenSeq = 0;

const encodeCursor = (offset: number) => btoa(JSON.stringify({ offset }));
function decodeCursor(cursor: string): number | null {
  try {
    const { offset } = JSON.parse(atob(cursor)) as { offset: unknown };
    return typeof offset === 'number' && Number.isInteger(offset) && offset >= 0 ? offset : null;
  } catch {
    return null;
  }
}

function readReason(body: unknown): { reason: string } | { fields: Record<string, string> } {
  const raw = (body as { reason?: unknown } | null)?.reason;
  if (typeof raw !== 'string') return { fields: { reason: 'Reason is required' } };
  const reason = raw.trim();
  if (reason.length < PAUSE_REASON_MIN)
    return { fields: { reason: `Reason must be at least ${PAUSE_REASON_MIN} characters` } };
  if (reason.length > PAUSE_REASON_MAX)
    return { fields: { reason: `Reason can be at most ${PAUSE_REASON_MAX} characters` } };
  return { reason };
}

/** Requests sent with a read-only token: anything but GET / HEAD is refused. Falls through otherwise. */
export const readOnlyGuard = http.all('/api/*', ({ request }) => {
  if (!isReadOnlyToken(request) || request.method === 'GET' || request.method === 'HEAD')
    return undefined;
  return error(403, 'READ_ONLY', 'Staff read-only view: changes are not allowed');
});

function statusChange(paused: boolean) {
  return async ({
    request,
    params,
  }: {
    request: Request;
    params: Record<string, string | readonly string[] | undefined>;
  }) => {
    await wait();
    if (!isStaff(request)) return notFound();
    const parsed = readReason(await request.json().catch(() => null));
    if ('fields' in parsed)
      return error(400, 'VALIDATION_ERROR', 'Validation failed', parsed.fields);
    const result = setCompanyPaused(String(params.id), paused);
    if (!result.ok) return error(result.status, result.code, result.message);
    return HttpResponse.json(result.company);
  };
}

export const platformHandlers = [
  http.get('/api/platform/merchants', async ({ request }) => {
    await wait();
    if (!isStaff(request)) return notFound();
    if (scenario() === 'platform-error') return error(500, 'SERVER_ERROR', 'Something went wrong');

    const p = new URL(request.url).searchParams;
    const fields: Record<string, string> = {};
    const limit = Number(p.get('limit') ?? 25);
    if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_MAX)
      fields.limit = `Limit must be 1 to ${PAGE_MAX}`;
    const status = p.get('status');
    if (status !== null && !STATUSES.includes(status as PlatformCompanyStatus)) {
      fields.status = 'Status must be ACTIVE, TRIAL or PAUSED';
    }
    const search = (p.get('search') ?? '').trim();
    if (search.length > 100) fields.search = 'Search can be at most 100 characters';
    const cursor = p.get('cursor');
    const offset = cursor ? decodeCursor(cursor) : 0;
    if (offset === null) fields.cursor = 'Invalid cursor';
    if (Object.keys(fields).length)
      return error(400, 'VALIDATION_ERROR', 'Validation failed', fields);

    const { nextOffset, ...page } = listCompanies({
      search: search || undefined,
      status: (status as PlatformCompanyStatus | null) ?? undefined,
      offset: offset ?? 0,
      limit,
    });
    return HttpResponse.json({
      ...page,
      nextCursor: nextOffset === null ? null : encodeCursor(nextOffset),
    });
  }),

  http.post('/api/platform/merchants/:id/pause', statusChange(true)),
  http.post('/api/platform/merchants/:id/resume', statusChange(false)),

  http.post('/api/platform/impersonate/:id', async ({ request, params }) => {
    await wait();
    if (!isStaff(request)) return notFound();
    const company = findCompany(String(params.id));
    if (!company) return error(404, 'NOT_FOUND', 'Company not found');
    tokenSeq += 1;
    return HttpResponse.json({
      token: `mock-staff.${company.id}.${tokenSeq}`,
      slug: company.slug,
      expiresAt: new Date(Date.now() + READ_ONLY_TTL_MS).toISOString(),
    });
  }),
];
