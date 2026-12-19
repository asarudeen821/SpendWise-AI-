import { delay, http, HttpResponse } from 'msw';
import type {
  CreatedSaving,
  LicenceFilter,
  LicencePool,
  LicencePoolItem,
  NextStepKind,
} from '@/api/licences';
import { env } from '@/lib/env';
import { formatINR } from '@/lib/formatINR';
import { addIdeas } from './recommendationsData';

/*
 * Acme's seat pool as drawn on the Licences design board: 4,180 seats paid for, 3,987 given to someone,
 * 3,412 used in the last 30 days, 193 not given to anyone (₹4.6 L a year). The eight biggest apps are
 * listed; the other 78 are not part of the board.
 */

interface Row {
  id: string;
  name: string;
  paid: number;
  /** Given but not used. */
  idle: number;
  /** Paid but not given. */
  unassigned: number;
  waiting: number;
}

const BOARD: Row[] = [
  {
    id: '7d0c2f4a-1b2c-4e5f-8a01-000000000001',
    name: 'Microsoft 365 E3',
    paid: 1650,
    idle: 26,
    unassigned: 20,
    waiting: 0,
  },
  {
    id: '7d0c2f4a-1b2c-4e5f-8a01-000000000002',
    name: 'Salesforce Sales Cloud',
    paid: 200,
    idle: 20,
    unassigned: 4,
    waiting: 4,
  },
  {
    id: '7d0c2f4a-1b2c-4e5f-8a01-000000000003',
    name: 'Adobe Creative Cloud',
    paid: 120,
    idle: 42,
    unassigned: 2,
    waiting: 0,
  },
  {
    id: '7d0c2f4a-1b2c-4e5f-8a01-000000000004',
    name: 'Zoom Business',
    paid: 380,
    idle: 156,
    unassigned: 68,
    waiting: 0,
  },
  {
    id: '7d0c2f4a-1b2c-4e5f-8a01-000000000005',
    name: 'Jira Software',
    paid: 450,
    idle: 29,
    unassigned: 19,
    waiting: 2,
  },
  {
    id: '7d0c2f4a-1b2c-4e5f-8a01-000000000006',
    name: 'Miro Business',
    paid: 120,
    idle: 61,
    unassigned: 24,
    waiting: 0,
  },
  {
    id: '7d0c2f4a-1b2c-4e5f-8a01-000000000007',
    name: 'Figma Organization',
    paid: 64,
    idle: 0,
    unassigned: 6,
    waiting: 6,
  },
  {
    id: '7d0c2f4a-1b2c-4e5f-8a01-000000000008',
    name: 'DocuSign Business',
    paid: 60,
    idle: 19,
    unassigned: 19,
    waiting: 0,
  },
];

const KPIS = { apps: 86, paid: 4180, assigned: 3987, used: 3412, unassigned: 193, value: 460_000 };

let rows: Row[] = BOARD.map((r) => ({ ...r }));
let kpis = { ...KPIS };
const ideas = new Set<string>();

export function resetLicencesMock() {
  rows = BOARD.map((r) => ({ ...r }));
  kpis = { ...KPIS };
  ideas.clear();
}

function nextStep(r: Row): { kind: NextStepKind; count: number } {
  const reusable = r.unassigned + r.idle;
  if (r.waiting > 0 && reusable > 0)
    return { kind: 'GIVE_TO_WAITING', count: Math.min(r.waiting, reusable) };
  if (r.unassigned >= 5) return { kind: 'REDUCE_UNASSIGNED', count: r.unassigned };
  if (r.idle > 0) return { kind: 'SEE_IDLE', count: r.idle };
  return { kind: 'NONE', count: 0 };
}

const toItem = (r: Row): LicencePoolItem => {
  const assigned = r.paid - r.unassigned;
  return {
    id: r.id,
    name: r.name,
    paid: r.paid,
    assigned,
    active30d: assigned - r.idle,
    idle: r.idle,
    unassigned: r.unassigned,
    waiting: r.waiting,
    unassignedValue: 0,
    bestNextStep: nextStep(r),
  };
};

export function poolFor(filter?: LicenceFilter): LicencePool {
  const items = rows
    .filter((r) =>
      filter === 'unassigned'
        ? r.unassigned > 0
        : filter === 'idle'
          ? r.idle >= r.paid * 0.1
          : true,
    )
    .map(toItem);
  return {
    kpis: {
      apps: kpis.apps,
      paid: kpis.paid,
      assigned: kpis.assigned,
      assignedPercent: Math.round((kpis.assigned / kpis.paid) * 100),
      used: kpis.used,
      usedPercent: Math.round((kpis.used / kpis.paid) * 100),
      unassigned: kpis.unassigned,
      unassignedValue: kpis.value,
      unassignedValueFormatted: formatINR(kpis.value),
    },
    items,
  };
}

const apiError = (status: number, code: string, message: string) =>
  HttpResponse.json({ error: { code, message } }, { status });

const validationError = (fields: Record<string, string>) =>
  HttpResponse.json(
    { error: { code: 'VALIDATION_ERROR', message: 'Validation failed', fields } },
    { status: 400 },
  );

/** What one seat costs a year on the board: ₹4.6 L for the 193 seats nobody holds. */
const PER_SEAT = KPIS.value / KPIS.unassigned;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The backend's createRecommendationBody: strict, kind REDUCE_QUANTITY, a uuid appId, count 1..100000. */
function checkReduceBody(
  body: unknown,
): { appId: string; count: number } | { fields: Record<string, string> } {
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    return { fields: { body: 'Invalid input' } };
  const b = body as Record<string, unknown>;
  const fields: Record<string, string> = {};
  if (b.kind !== 'REDUCE_QUANTITY') fields.kind = 'Invalid input: expected "REDUCE_QUANTITY"';
  if (typeof b.appId !== 'string' || !UUID.test(b.appId)) fields.appId = 'Invalid app id';
  const count = b.count;
  if (typeof count !== 'number' || !Number.isInteger(count)) fields.count = 'Use a whole number';
  else if (count < 1) fields.count = 'Reduce by at least 1 seat';
  else if (count > 100000) fields.count = 'That is too many seats';
  for (const key of Object.keys(b)) {
    if (!['kind', 'appId', 'count'].includes(key)) fields[key] = `Unrecognized key: "${key}"`;
  }
  if (Object.keys(fields).length > 0) return { fields };
  return { appId: b.appId as string, count: count as number };
}

export function reassignMock(id: string, count: number) {
  const row = rows.find((r) => r.id === id);
  if (!row) return apiError(404, 'NOT_FOUND', 'Subscription not found');
  if (row.waiting === 0)
    return apiError(422, 'NO_ONE_WAITING', 'Nobody is waiting for a seat of this app');
  const limit = Math.min(row.waiting, row.unassigned + row.idle);
  if (count > limit)
    return apiError(422, 'TOO_MANY_SEATS', `Only ${limit} seats can be given right now`);

  const fromUnassigned = Math.min(row.unassigned, count);
  const reclaimed = count - fromUnassigned;
  row.unassigned -= fromUnassigned;
  row.idle -= reclaimed;
  row.waiting -= count;
  // New seats are given out but not used yet, so they count as unused until they are
  row.idle += count;
  kpis = {
    ...kpis,
    assigned: kpis.assigned + fromUnassigned,
    unassigned: kpis.unassigned - fromUnassigned,
    value: Math.max(0, kpis.value - Math.round((kpis.value / KPIS.unassigned) * fromUnassigned)),
  };
  return HttpResponse.json({
    given: count,
    fromUnassigned,
    reclaimed,
    stillWaiting: row.waiting,
    item: toItem(row),
  });
}

export const licenceHandlers = [
  http.get('/api/licences/pool', async ({ request }) => {
    await delay(env.isTest ? 0 : 300);
    const raw = new URL(request.url).searchParams.get('filter');
    if (raw && raw !== 'unassigned' && raw !== 'idle') {
      return apiError(400, 'VALIDATION_ERROR', 'Validation failed');
    }
    return HttpResponse.json(poolFor((raw as LicenceFilter | null) ?? undefined));
  }),

  http.post('/api/licences/:id/reassign', async ({ params, request }) => {
    await delay(env.isTest ? 0 : 400);
    const { count } = (await request.json()) as { count: number };
    return reassignMock(String(params.id), count);
  }),

  http.post('/api/recommendations', async ({ request }) => {
    await delay(env.isTest ? 0 : 300);
    const body: unknown = await request.json().catch(() => null);
    const checked = checkReduceBody(body);
    if ('fields' in checked) return validationError(checked.fields);
    const { appId, count } = checked;
    const row = rows.find((r) => r.id === appId);
    if (!row) return apiError(404, 'NOT_FOUND', 'Subscription not found');
    const reducible = row.unassigned + row.idle;
    if (count > reducible) {
      return apiError(
        422,
        'TOO_MANY_SEATS',
        `${row.name} has only ${reducible} ${reducible === 1 ? 'seat' : 'seats'} that can be given up`,
      );
    }
    const title = `Reduce ${row.name} by ${count} ${count === 1 ? 'seat' : 'seats'}`;
    if (ideas.has(title))
      return apiError(409, 'CONFLICT', 'This idea is already on the Savings ideas list');
    ideas.add(title);

    // As the backend's serializeSaving
    const now = new Date().toISOString();
    const amount = Math.round(count * PER_SEAT);
    const saving: CreatedSaving = {
      id: crypto.randomUUID(),
      type: 'UNUSED_SEATS',
      title,
      amount,
      amountFormatted: formatINR(amount),
      status: 'OPEN',
      app: { id: row.id, name: row.name },
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      createdAt: now,
      updatedAt: now,
    };
    // It shows on Savings ideas straight away, so "See the new idea" lands on it
    addIdeas(request.headers.get('X-Merchant-Id'), [
      {
        id: saving.id,
        type: 'reduce-quantity',
        app: row.name,
        owner: null,
        confidence: 'High',
        title,
        reason: `Added from Licences: ${count} ${count === 1 ? 'seat' : 'seats'} nobody needs.`,
        evidence: [],
        saving: amount,
        rule: null,
      },
    ]);
    return HttpResponse.json(saving, { status: 201 });
  }),
];
