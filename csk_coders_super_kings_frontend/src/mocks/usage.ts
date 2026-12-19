import { delay, http, HttpResponse } from 'msw';
import type { UsageOrder, UsagePeriod, UsageQuery } from '@/api/usage';
import { env } from '@/lib/env';
import {
  importUsageMock,
  usageAppsFor,
  usageByTeamFor,
  usageSummaryFor,
  usageTrendFor,
} from './usageData';

/*
 * Usage analytics. Same URLs, shapes, validation and error codes as the backend.
 * ?scenario=usage-error on the page URL shows the error states, ?scenario=usage-slow the skeletons.
 */

const PERIODS: UsagePeriod[] = ['30d', '90d', '6m', '12m'];
const companyOf = (request: Request) => request.headers.get('X-Merchant-Id');
const scenario = () => new URLSearchParams(globalThis.location?.search ?? '').get('scenario');
const wait = async (ms = 350) => {
  if (scenario() === 'usage-slow') await delay(4000);
  else await delay(env.isTest ? 0 : ms);
};

const invalid = (fields: Record<string, string>) =>
  HttpResponse.json(
    { error: { code: 'VALIDATION_ERROR', message: 'Validation failed', fields } },
    { status: 400 },
  );
const failed = () =>
  HttpResponse.json(
    { error: { code: 'SERVER_ERROR', message: 'Something went wrong' } },
    { status: 500 },
  );

type Parsed =
  | { ok: true; q: UsageQuery; order: UsageOrder; limit: number }
  | { ok: false; fields: Record<string, string> };

function parse(url: URL, withList: boolean): Parsed {
  const p = url.searchParams;
  const allowed = new Set(['period', 'dept', 'app', ...(withList ? ['order', 'limit'] : [])]);
  const fields: Record<string, string> = {};
  for (const key of p.keys()) if (!allowed.has(key)) fields[key] = 'Unknown field';
  const period = (p.get('period') ?? '6m') as UsagePeriod;
  if (!PERIODS.includes(period)) fields.period = 'Use 30d, 90d, 6m or 12m';
  const app = p.get('app')?.trim();
  if (app && app.length > 100) fields.app = 'Use at most 100 characters';
  const order = (p.get('order') ?? 'desc') as UsageOrder;
  if (order !== 'asc' && order !== 'desc') fields.order = 'Use asc or desc';
  const limit = Number(p.get('limit') ?? 5);
  if (!Number.isInteger(limit) || limit < 1 || limit > 20)
    fields.limit = 'At least 1 and at most 20';
  if (Object.keys(fields).length) return { ok: false, fields };
  return {
    ok: true,
    q: { period, dept: p.get('dept') || undefined, app: app || undefined },
    order,
    limit,
  };
}

export const usageHandlers = [
  http.get('/api/usage/summary', async ({ request }) => {
    await wait();
    if (scenario() === 'usage-error') return failed();
    const r = parse(new URL(request.url), false);
    if (!r.ok) return invalid(r.fields);
    return HttpResponse.json(usageSummaryFor(companyOf(request), r.q));
  }),

  http.get('/api/usage/trend', async ({ request }) => {
    await wait(450);
    if (scenario() === 'usage-error') return failed();
    const r = parse(new URL(request.url), false);
    if (!r.ok) return invalid(r.fields);
    return HttpResponse.json(usageTrendFor(companyOf(request), r.q));
  }),

  http.get('/api/usage/by-team', async ({ request }) => {
    await wait();
    if (scenario() === 'usage-error') return failed();
    const r = parse(new URL(request.url), false);
    if (!r.ok) return invalid(r.fields);
    return HttpResponse.json(usageByTeamFor(companyOf(request), r.q));
  }),

  http.get('/api/usage/apps', async ({ request }) => {
    await wait();
    if (scenario() === 'usage-error') return failed();
    const r = parse(new URL(request.url), true);
    if (!r.ok) return invalid(r.fields);
    return HttpResponse.json(usageAppsFor(companyOf(request), r.q, r.order, r.limit));
  }),

  http.post('/api/usage/events', async ({ request }) => {
    await wait();
    let body: { events?: unknown } = {};
    try {
      body = ((await request.json()) ?? {}) as { events?: unknown };
    } catch {
      /* empty body */
    }
    const events = Array.isArray(body.events) ? (body.events as Record<string, unknown>[]) : null;
    if (!events || events.length === 0) return invalid({ events: 'Send at least 1 event' });
    if (events.length > 5000) return invalid({ events: 'Send at most 5,000 events at a time' });
    return HttpResponse.json(importUsageMock(events), { status: 201 });
  }),
];
