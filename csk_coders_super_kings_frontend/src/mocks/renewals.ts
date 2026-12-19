import { delay, http, HttpResponse } from 'msw';
import type { DecisionInput, RenewalStatusFilter, RenewalWindow } from '@/api/renewals';
import { env } from '@/lib/env';
import { mockAccounts } from './data';
import {
  allRenewalsMock,
  decideRenewalMock,
  getRenewalMock,
  icsMock,
  listRenewalsMock,
  undoRenewalMock,
} from './renewalsData';

/*
 * Renewals. Same URLs, shapes, validation and error codes as the backend.
 * ?scenario=renewals-error on the page URL shows the error states, ?scenario=renewals-slow the skeletons.
 */

const WINDOWS: RenewalWindow[] = ['30', '60', '90', 'all'];
const STATUSES: RenewalStatusFilter[] = ['needs_decision', 'being_approved'];
const CHOICES = ['RENEW', 'CHANGE', 'CANCEL'];
const companyOf = (request: Request) => request.headers.get('X-Merchant-Id');
const scenario = () => new URLSearchParams(globalThis.location?.search ?? '').get('scenario');
const wait = async (ms = 350) => {
  if (scenario() === 'renewals-slow') await delay(4000);
  else await delay(env.isTest ? 0 : ms);
};
const error = (status: number, code: string, message: string, fields?: Record<string, string>) =>
  HttpResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status });
const invalid = (fields: Record<string, string>) =>
  error(400, 'VALIDATION_ERROR', 'Validation failed', fields);

const shortName = (full: string) => {
  const [first, ...rest] = full.trim().split(/\s+/);
  const last = rest[rest.length - 1];
  return last ? `${first} ${last[0]!.toUpperCase()}.` : (first ?? full);
};

/**
 * Who is asking, from the mock access token ("mock-access.<base64 email>"). Tests sign in with a bare token,
 * so without one the person is Dev and nothing is refused here (the screen hides what a role can't do).
 */
function whoOf(request: Request): { id: string; name: string; role: string | null } {
  const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  const [prefix, encoded] = token.split('.');
  const dev = mockAccounts['dev@consultant.app']!.user;
  if (prefix !== 'mock-access' || !encoded)
    return { id: dev.id, name: shortName(dev.name), role: null };
  try {
    const account = mockAccounts[atob(encoded)];
    if (!account) return { id: dev.id, name: shortName(dev.name), role: null };
    const role =
      account.memberships.find((m) => m.companyId === companyOf(request))?.role ?? 'VIEWER';
    return { id: account.user.id, name: shortName(account.user.name), role };
  } catch {
    return { id: dev.id, name: shortName(dev.name), role: null };
  }
}

const slugOf = (request: Request) =>
  /\/m\/([^/]+)\//.exec(globalThis.location?.pathname ?? '')?.[1] ?? companyOf(request) ?? '';

const calendar = (text: string, fileName: string) =>
  new HttpResponse(text, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${fileName}"`,
    },
  });

export const renewalsHandlers = [
  http.get('/api/renewals', async ({ request }) => {
    await wait();
    if (scenario() === 'renewals-error') return error(500, 'SERVER_ERROR', 'Something went wrong');
    const p = new URL(request.url).searchParams;
    const fields: Record<string, string> = {};
    for (const key of p.keys())
      if (!['window', 'status', 'app', 'limit', 'cursor'].includes(key))
        fields[key] = 'Unknown field';
    const window = (p.get('window') ?? '60') as RenewalWindow;
    if (!WINDOWS.includes(window)) fields.window = 'Use 30, 60, 90 or all';
    const status = p.get('status') as RenewalStatusFilter | null;
    if (status && !STATUSES.includes(status))
      fields.status = 'Use needs_decision or being_approved';
    const limit = Number(p.get('limit') ?? 25);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      fields.limit = 'Limit must be 1 to 100';
    const cursor = p.get('cursor');
    if (cursor && !/^o:\d{1,6}$/.test(cursor)) fields.cursor = 'Invalid cursor';
    if (Object.keys(fields).length) return invalid(fields);
    return HttpResponse.json(
      listRenewalsMock(companyOf(request), { window, status: status ?? undefined }, limit, cursor),
    );
  }),

  // Before /:id/ics
  http.get('/api/renewals/ics', async ({ request }) => {
    await wait(200);
    const window = (new URL(request.url).searchParams.get('window') ?? '60') as RenewalWindow;
    if (!WINDOWS.includes(window)) return invalid({ window: 'Use 30, 60, 90 or all' });
    const items = allRenewalsMock(companyOf(request)).filter(
      (i) =>
        !i.noticePassed &&
        i.daysToRenewal >= 0 &&
        (window === 'all' || i.daysToRenewal <= Number(window)),
    );
    return calendar(
      icsMock(items, slugOf(request)),
      `renewal-notice-dates-${window === 'all' ? 'all' : `${window}-days`}.ics`,
    );
  }),

  http.get('/api/renewals/:id/ics', async ({ request, params }) => {
    await wait(200);
    const item = getRenewalMock(companyOf(request), String(params.id));
    if (!item) return error(404, 'NOT_FOUND', 'Renewal not found');
    if (item.noticePassed) {
      return error(
        422,
        'NOTICE_PASSED',
        `The notice date for ${item.app} has passed, so it renews automatically`,
      );
    }
    return calendar(
      icsMock([item], slugOf(request)),
      `${item.app.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-notice.ics`,
    );
  }),

  http.post('/api/renewals/:id/decision', async ({ request, params }) => {
    await wait(500);
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const fields: Record<string, string> = {};
    if (!body || typeof body !== 'object')
      return invalid({ choice: 'Choose RENEW, CHANGE or CANCEL' });
    for (const key of Object.keys(body))
      if (!['choice', 'seats', 'note'].includes(key)) fields[key] = 'Unknown field';
    if (typeof body.choice !== 'string' || !CHOICES.includes(body.choice))
      fields.choice = 'Choose RENEW, CHANGE or CANCEL';
    if (
      body.seats !== undefined &&
      (typeof body.seats !== 'number' || !Number.isInteger(body.seats) || body.seats < 1)
    ) {
      fields.seats = 'Keep at least 1 seat';
    }
    if (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 500))
      fields.note = 'Use at most 500 characters';
    if (Object.keys(fields).length) return invalid(fields);
    const input: DecisionInput = {
      choice: body.choice as DecisionInput['choice'],
      seats: body.seats as number | undefined,
      note: typeof body.note === 'string' && body.note.trim() ? body.note.trim() : undefined,
    };
    const out = decideRenewalMock(companyOf(request), String(params.id), input, whoOf(request));
    if (!out.ok) return error(out.status, out.code, out.message, out.fields);
    return HttpResponse.json(out.result, { status: 201 });
  }),

  http.post('/api/renewals/:id/decision/undo', async ({ request, params }) => {
    await wait(300);
    const out = undoRenewalMock(companyOf(request), String(params.id), whoOf(request).id);
    if (!out.ok) return error(out.status, out.code, out.message);
    return HttpResponse.json(out.result);
  }),
];
