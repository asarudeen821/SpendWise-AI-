import { delay, http, HttpResponse } from 'msw';
import type { SearchResults } from '@/api/search';
import { env } from '@/lib/env';
import { formatINR } from '@/lib/formatINR';
import { contractListFor } from './contractsData';
import { peopleListFor, personDetailFor } from './peopleData';
import { subscriptionsFor } from './subscriptionsData';
import { vendorListFor } from './vendorsData';

/*
 * GET /api/search?q= (the Ctrl K palette). Same shape, limits and validation as the backend.
 * It reads the other mocks' stores, so what is added or changed on those screens is found here too.
 * No store of its own, so nothing to reset.
 */

const LIMIT = 8;
const companyOf = (request: Request) => request.headers.get('X-Merchant-Id');
const wait = () => delay(env.isTest ? 0 : 200);

const invalid = (q: string) =>
  HttpResponse.json(
    {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        fields: {
          q:
            q.length > 80
              ? 'Keep the search to 80 characters or fewer'
              : 'Type at least 2 characters',
        },
      },
    },
    { status: 400 },
  );

/** As the backend: names that start with the words first, then A to Z; at most 8. */
function rank<T>(items: T[], nameOf: (t: T) => string, needle: string): T[] {
  return [...items]
    .sort((a, b) => {
      const sa = nameOf(a).toLowerCase().startsWith(needle) ? 0 : 1;
      const sb = nameOf(b).toLowerCase().startsWith(needle) ? 0 : 1;
      return sa - sb || nameOf(a).toLowerCase().localeCompare(nameOf(b).toLowerCase());
    })
    .slice(0, LIMIT);
}

export function searchFor(companyId: string | null, raw: string): SearchResults {
  const needle = raw.trim().toLowerCase();
  const has = (s: string | null | undefined) => (s ?? '').toLowerCase().includes(needle);

  const apps = rank(
    subscriptionsFor(companyId).filter((s) => s.status !== 'cancelled' && has(s.name)),
    (s) => s.name,
    needle,
  ).map((s) => ({
    id: s.id,
    name: s.name,
    yearlyCost: s.yearlyCost,
    yearlyCostFormatted: formatINR(s.yearlyCost),
  }));

  const vendors = rank(
    vendorListFor(companyId, '').items.filter((v) => has(v.name)),
    (v) => v.name,
    needle,
  ).map((v) => ({ id: v.id, name: v.name }));

  // By name, main email or another email they use
  const people = rank(
    peopleListFor(companyId, {}, 10_000, null).items.filter((p) => {
      if (has(p.name)) return true;
      const detail = personDetailFor(companyId, p.id)?.person;
      return has(detail?.email) || (detail?.aliases ?? []).some(has);
    }),
    (p) => p.name,
    needle,
  ).map((p) => ({ id: p.id, name: p.name, team: p.team }));

  const contracts = contractListFor(companyId, { filter: null, q: '', limit: 100, cursor: null })
    .items.filter((c) => has(c.appName) || has(c.vendorName) || has(c.reference))
    .map((c) => ({
      id: c.id,
      title: c.appName ?? c.reference ?? c.vendorName,
      vendor: c.vendorName,
    }));

  return { apps, vendors, people, contracts: rank(contracts, (c) => c.title, needle) };
}

export const searchHandlers = [
  http.get('/api/search', async ({ request }) => {
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') ?? '').trim();
    if (q.length < 2 || q.length > 80) return invalid(q);
    await wait();
    return HttpResponse.json(searchFor(companyOf(request), q) satisfies SearchResults);
  }),
];
