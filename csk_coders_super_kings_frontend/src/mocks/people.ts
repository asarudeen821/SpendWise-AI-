import { delay, http, HttpResponse } from 'msw';
import type { PeopleFilter } from '@/api/people';
import { env } from '@/lib/env';
import { mockAccounts } from './data';
import {
  peopleListFor,
  personDetailFor,
  sendFromPersonMock,
  undoFromPersonMock,
} from './peopleData';

/*
 * People. Same URLs, shapes, validation and error codes as the backend.
 * ?scenario=people-error on the page URL shows the error states, ?scenario=people-slow the skeletons.
 */

const FILTERS: PeopleFilter[] = ['unused', 'left_with_seats', 'moved', 'inactive30'];
const ACTORS = ['OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'PLATFORM_ADMIN'];
const companyOf = (request: Request) => request.headers.get('X-Merchant-Id');
const scenario = () => new URLSearchParams(globalThis.location?.search ?? '').get('scenario');
const wait = async (ms = 350) => {
  if (scenario() === 'people-slow') await delay(4000);
  else await delay(env.isTest ? 0 : ms);
};

const error = (status: number, code: string, message: string, fields?: Record<string, string>) =>
  HttpResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status });
const invalid = (fields: Record<string, string>) =>
  error(400, 'VALIDATION_ERROR', 'Validation failed', fields);

/**
 * The signed-in account's role in the request's company, from the mock access token ("mock-access.<base64 email>").
 * Tests sign in with a bare token and pick the role on screen, so without a mock token nothing is refused here.
 */
function roleOf(request: Request): string | null {
  const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  const [prefix, encoded] = token.split('.');
  if (prefix !== 'mock-access' || !encoded) return null;
  try {
    const account = mockAccounts[atob(encoded)];
    return account?.memberships.find((m) => m.companyId === companyOf(request))?.role ?? 'VIEWER';
  } catch {
    return null;
  }
}

const ids = (v: unknown): string[] | null =>
  Array.isArray(v) &&
  v.length >= 1 &&
  v.length <= 50 &&
  v.every((x) => typeof x === 'string' && x.length > 0 && x.length <= 64)
    ? [...new Set(v as string[])]
    : null;

export const peopleHandlers = [
  http.get('/api/people', async ({ request }) => {
    await wait();
    if (scenario() === 'people-error') return error(500, 'SERVER_ERROR', 'Something went wrong');
    const p = new URL(request.url).searchParams;
    const fields: Record<string, string> = {};
    for (const key of p.keys())
      if (!['filter', 'search', 'limit', 'cursor'].includes(key)) fields[key] = 'Unknown field';
    const filter = p.get('filter') as PeopleFilter | null;
    if (filter && !FILTERS.includes(filter))
      fields.filter = 'Use unused, left_with_seats, moved or inactive30';
    const search = p.get('search')?.trim();
    if (search && search.length > 100) fields.search = 'Use at most 100 characters';
    const limit = Number(p.get('limit') ?? 25);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      fields.limit = 'At least 1 and at most 100';
    const cursor = p.get('cursor');
    if (cursor && !/^o:\d{1,6}$/.test(cursor)) fields.cursor = 'Invalid cursor';
    if (Object.keys(fields).length) return invalid(fields);
    return HttpResponse.json(
      peopleListFor(
        companyOf(request),
        { filter: filter ?? undefined, search: search || undefined },
        limit,
        cursor,
      ),
    );
  }),

  http.get('/api/people/unmatched', async () => {
    await wait();
    return HttpResponse.json({ items: [], nextCursor: null });
  }),

  http.get('/api/people/:id', async ({ request, params }) => {
    await wait(300);
    if (scenario() === 'people-error') return error(500, 'SERVER_ERROR', 'Something went wrong');
    const found = personDetailFor(companyOf(request), String(params.id));
    return found ? HttpResponse.json(found) : error(404, 'NOT_FOUND', 'Person not found');
  }),

  http.post('/api/recommendations/from-person/:id', async ({ request, params }) => {
    await wait(500);
    const role = roleOf(request);
    if (role !== null && !ACTORS.includes(role))
      return error(403, 'FORBIDDEN', 'Your role can’t send seats for approval');
    const body = (await request.json().catch(() => null)) as { subscriptionIds?: unknown } | null;
    const chosen = ids(body?.subscriptionIds);
    if (!body || Object.keys(body).some((k) => k !== 'subscriptionIds') || !chosen) {
      return invalid({ subscriptionIds: 'Choose between 1 and 50 seats' });
    }
    const out = sendFromPersonMock(companyOf(request), String(params.id), chosen);
    if (!out.ok) return error(out.status, out.code, out.message);
    return HttpResponse.json(out.result, { status: 201 });
  }),

  http.post('/api/recommendations/from-person/:id/undo', async ({ request, params }) => {
    await wait(300);
    const body = (await request.json().catch(() => null)) as { approvalIds?: unknown } | null;
    const chosen = ids(body?.approvalIds);
    if (!chosen) return invalid({ approvalIds: 'Choose between 1 and 50 approvals' });
    const out = undoFromPersonMock(companyOf(request), String(params.id), chosen);
    if (!out.ok)
      return error(out.status, out.status === 409 ? 'ALREADY_DECIDED' : 'NOT_FOUND', out.message);
    return HttpResponse.json(out.result);
  }),
];
