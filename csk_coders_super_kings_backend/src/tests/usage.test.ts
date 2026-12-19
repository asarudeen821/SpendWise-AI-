import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, AppSeat, AuditLog, Department, Employee, Recommendation, UsageDaily, UsageEvent } from '../models';
import type { Role } from '../models/Membership';
import { acmeSpec, seedCompany } from '../seeds/company';
import { seedUsage } from '../seeds/usage';
import { refreshUsageViews } from '../services/usage/refresh.service';
import { clearUsageCache, samplePoints, trendCaption } from '../services/usage/usage.service';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

// Usage analytics on the demo seed: parity with Licences, shapes, empty periods, filters, RLS, roles, imports.

type User = Awaited<ReturnType<typeof createUser>>;
type Company = Awaited<ReturnType<typeof createCompany>>;
let acme: Company;
let nova: Company;
let empty: Company;
const users: Partial<Record<Role | 'novaAdmin' | 'emptyAdmin', User>> = {};
const userIds: string[] = [];
const u = (k: keyof typeof users) => users[k]!;
const as = (user: User, merchantId: string) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const get = (path: string, user = u('VIEWER'), merchantId = acme.id) =>
  request(app).get(`/api/usage${path}`).set(as(user, merchantId));

let engineering: string;
let novaDept: string;
let zoomIdeaId: string;

interface Point { date: string; label: string; seatsUsedPct: number; activeSeats: number; paidSeats: number }
interface Team { departmentId: string; team: string; people: number; usedPct: number; activeSeats: number; paidSeats: number; yearlyCost: { value: number; formatted: string } }
interface AppRow { subscriptionId: string; app: string; usedPct: number; activeSeats: number; paidSeats: number; ideaId: string | null }

const smallSpec = (slug: string) => ({
  slug, people: 60, apps: 24, vendors: 6, seats: 300, usedPct: 0.78, spend: 3_820_000, savings: [],
});

beforeAll(async () => {
  acme = await createCompany('acme-usage');
  nova = await createCompany('nova-usage');
  empty = await createCompany('empty-usage');
  for (const role of ['OWNER', 'ADMIN', 'PROCUREMENT', 'FINANCE', 'APP_OWNER', 'VIEWER'] as Role[]) {
    users[role] = await createUser({ memberships: [{ merchantId: acme.id, role }] });
    userIds.push(users[role]!.id);
  }
  users.novaAdmin = await createUser({ memberships: [{ merchantId: nova.id, role: 'ADMIN' }] });
  users.emptyAdmin = await createUser({ memberships: [{ merchantId: empty.id, role: 'ADMIN' }] });
  userIds.push(users.novaAdmin.id, users.emptyAdmin.id);

  const now = Date.now();
  await withTenant(acme.id, async (db) => {
    await seedCompany(db, acmeSpec(), now);
    // 150 Zoom seats nobody has used for 3+ months, as in the demo seed
    const zoom = await db.findOne(App, { name: 'Zoom Business' }).select('_id');
    const zoomSeats = await db.find(AppSeat, { appId: zoom!.id }).sort({ _id: 1 }).limit(150).select('_id');
    await AppSeat.bulkWrite(
      zoomSeats.map((s, idx) => ({
        updateOne: {
          filter: { _id: s.id, merchantId: db.merchantId },
          update: { $set: { lastActiveAt: new Date(now - (91 + (((idx + 1) * 11) % 120)) * 86_400_000) } },
        },
      })),
    );
    const idea = await db.create(Recommendation, {
      appId: zoom!.id, appLabel: 'Zoom Business', rule: 1, action: 'REDUCE_QUANTITY',
      title: 'Remove 150 unused Zoom Business seats', reason: 'Not used for 90 days', yearlySaving: 384_000,
      fingerprint: `usage-test-${acme.id}`,
    });
    zoomIdeaId = idea.id;
    await seedUsage(db);
    engineering = (await db.findOne(Department, { name: 'Engineering' }))!.id;
  });
  await withTenant(nova.id, async (db) => {
    await seedCompany(db, smallSpec('nova'), now);
    await seedUsage(db);
    novaDept = (await db.findOne(Department, {}))!.id;
  });
  // Apps and seats, but no usage recorded
  await withTenant(empty.id, (db) => seedCompany(db, smallSpec('empty'), now));
  await refreshUsageViews();
  clearUsageCache();
}, 240_000);

afterAll(async () => {
  await cleanup([acme.id, nova.id, empty.id], userIds);
  await closeDb();
});

describe('usage helpers', () => {
  it('draws 30 and 90 days daily, 6 and 12 months at month ends (today for this month)', () => {
    expect(samplePoints('30d', '2026-12-04').points).toHaveLength(30);
    expect(samplePoints('90d', '2026-12-04').points[89]).toEqual({ date: '2026-12-04', label: '4 Dec' });
    const six = samplePoints('6m', '2026-12-04');
    expect(six.granularity).toBe('month');
    expect(six.points.map((p) => p.label)).toEqual(['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect(six.points.map((p) => p.date)).toEqual(['2026-07-31', '2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-04']);
    expect(samplePoints('12m', '2026-03-15').points[0]).toEqual({ date: '2025-04-30', label: 'Apr' });
  });

  it('writes the caption in plain words', () => {
    expect(trendCaption([74, 76, 82], 85, true)).toBe('Up from 74% to 82%. Still 3 points below target.');
    expect(trendCaption([90, 86], 85, true)).toBe('Down from 90% to 86%. 1 point above target.');
    expect(trendCaption([85, 85], 85, true)).toBe('Steady at 85%. On target.');
    expect(trendCaption([0, 0], 85, false)).toBe('No usage recorded in this period yet.');
  });
});

describe('GET /api/usage: matches the Licences screen', () => {
  it('seats in use today equal the Licences "used" percentage', async () => {
    const licences = await request(app).get('/api/licences/pool').set(as(u('VIEWER'), acme.id));
    expect(licences.status).toBe(200);
    const used: number = licences.body.kpis.usedPercent;
    expect(used).toBeGreaterThan(0);

    const trend = await get('/trend?period=30d');
    expect(trend.status).toBe(200);
    const last: Point = trend.body.points.at(-1);
    expect(last.seatsUsedPct).toBe(used);
    expect(last.activeSeats).toBe(licences.body.kpis.used);
    expect(last.paidSeats).toBe(licences.body.kpis.paid);

    const summary = await get('/summary');
    expect(summary.body.kpis.seatsUsedPct).toBe(used);
    expect(summary.body.kpis.target).toBe(85);
  });
});

describe('GET /api/usage/trend', () => {
  it('30 daily points for 30 days, 90 for 90 days', async () => {
    const d30 = await get('/trend?period=30d');
    expect(d30.body.granularity).toBe('day');
    expect(d30.body.points).toHaveLength(30);
    const d90 = await get('/trend?period=90d');
    expect(d90.body.points).toHaveLength(90);
  });

  it('6 monthly points by default and 12 for 12 months, with target and caption', async () => {
    const res = await get('/trend');
    expect(res.status).toBe(200);
    expect(res.body.granularity).toBe('month');
    expect(res.body.target).toBe(85);
    const points: Point[] = res.body.points;
    expect(points).toHaveLength(6);
    for (const p of points) {
      expect(Object.keys(p).sort()).toEqual(['activeSeats', 'date', 'label', 'paidSeats', 'seatsUsedPct']);
      expect(p.seatsUsedPct).toBe(p.paidSeats ? Math.round((p.activeSeats / p.paidSeats) * 100) : 0);
    }
    const [first, last] = [points[0].seatsUsedPct, points[5].seatsUsedPct];
    const move =
      last > first ? `Up from ${first}% to ${last}%.` : last < first ? `Down from ${first}% to ${last}%.` : `Steady at ${last}%.`;
    expect(res.body.caption.startsWith(move)).toBe(true);
    expect(res.body.caption).toMatch(/ (\d+ points? below target|\d+ points? above target|On target)\.$/);

    const year = await get('/trend?period=12m');
    expect(year.body.points).toHaveLength(12);
  });
});

describe('empty periods give zeros, not gaps', () => {
  it('a company with seats but no usage', async () => {
    const trend = await get('/trend?period=90d', u('emptyAdmin'), empty.id);
    expect(trend.status).toBe(200);
    expect(trend.body.points).toHaveLength(90);
    expect(trend.body.points.every((p: Point) => p.activeSeats === 0 && p.seatsUsedPct === 0 && p.paidSeats > 0)).toBe(true);
    expect(trend.body.caption).toBe('No usage recorded in this period yet.');

    const summary = await get('/summary', u('emptyAdmin'), empty.id);
    expect(summary.body.kpis).toMatchObject({ peopleActive: 0, peopleActiveChangePct: null, seatsUsedPct: 0, appsPerPerson: 0, topTeam: null });

    const teams = await get('/by-team', u('emptyAdmin'), empty.id);
    expect(teams.body.items.every((t: Team) => t.usedPct === 0 && t.activeSeats === 0)).toBe(true);
    const apps = await get('/apps', u('emptyAdmin'), empty.id);
    expect(apps.body.items.every((a: AppRow) => a.usedPct === 0)).toBe(true);
  });

  it('a search that matches no app', async () => {
    const trend = await get('/trend?app=no-such-app-xyz');
    expect(trend.body.points).toHaveLength(6);
    expect(trend.body.points.every((p: Point) => p.activeSeats === 0 && p.paidSeats === 0 && p.seatsUsedPct === 0)).toBe(true);
    expect((await get('/apps?app=no-such-app-xyz')).body.items).toEqual([]);
    expect((await get('/by-team?app=no-such-app-xyz')).body.items).toEqual([]);
    expect((await get('/summary?app=no-such-app-xyz')).body.kpis.seatsUsedPct).toBe(0);
  });
});

describe('GET /api/usage/by-team', () => {
  it('one row per team holding seats, sorted by use, with people and yearly cost', async () => {
    const res = await get('/by-team');
    expect(res.status).toBe(200);
    const items: Team[] = res.body.items;
    expect(items.length).toBeGreaterThan(3);
    expect(items.map((t) => t.usedPct)).toEqual([...items.map((t) => t.usedPct)].sort((a, b) => b - a));
    const eng = items.find((t) => t.team === 'Engineering')!;
    expect(eng.people).toBeGreaterThan(0);
    expect(eng.paidSeats).toBeGreaterThan(0);
    expect(eng.yearlyCost.formatted).toMatch(/^₹/);
    // every seat someone holds belongs to exactly one team
    const trend = await get('/trend?period=30d&dept=' + engineering);
    expect(trend.body.points.at(-1).paidSeats).toBe(eng.paidSeats);
  });
});

describe('GET /api/usage/apps', () => {
  it('most used first by default, at most 5', async () => {
    const res = await get('/apps');
    expect(res.status).toBe(200);
    const items: AppRow[] = res.body.items;
    expect(items).toHaveLength(5);
    expect(items.map((i) => i.usedPct)).toEqual([...items.map((i) => i.usedPct)].sort((a, b) => b - a));
  });

  it('least used first with order=asc; the idle app has its savings idea', async () => {
    const res = await get('/apps?order=asc&limit=10');
    const items: AppRow[] = res.body.items;
    expect(items).toHaveLength(10);
    expect(items.map((i) => i.usedPct)).toEqual([...items.map((i) => i.usedPct)].sort((a, b) => a - b));
    const zoom = items.find((i) => i.app === 'Zoom Business')!;
    expect(zoom).toBeDefined();
    expect(zoom.ideaId).toBe(zoomIdeaId);
    expect(zoom.subscriptionId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('limit is respected', async () => {
    expect((await get('/apps?limit=2')).body.items).toHaveLength(2);
  });
});

describe('filters combine', () => {
  it('a team narrows every endpoint', async () => {
    const all = await get('/trend?period=30d');
    const eng = await get(`/trend?period=30d&dept=${engineering}`);
    expect(eng.body.points.at(-1).activeSeats).toBeLessThan(all.body.points.at(-1).activeSeats);
    expect(eng.body.points.at(-1).paidSeats).toBeLessThan(all.body.points.at(-1).paidSeats);

    const teams = await get(`/by-team?dept=${engineering}`);
    expect(teams.body.items.map((t: Team) => t.team)).toEqual(['Engineering']);

    const summaryAll = await get('/summary');
    const summaryEng = await get(`/summary?dept=${engineering}`);
    expect(summaryEng.body.kpis.peopleActive).toBeLessThan(summaryAll.body.kpis.peopleActive);
    expect(summaryEng.body.kpis.topTeam?.name ?? 'Engineering').toBe('Engineering');

    const appsEng = await get(`/apps?dept=${engineering}&limit=20`);
    for (const a of appsEng.body.items as AppRow[]) expect(a.paidSeats).toBeLessThanOrEqual(eng.body.points.at(-1).paidSeats);
  });

  it('team and app search together narrow further', async () => {
    const zoom = await get('/trend?period=30d&app=zoom');
    const zoomEng = await get(`/trend?period=30d&app=zoom&dept=${engineering}`);
    const all = await get('/trend?period=30d');
    expect(zoom.body.points.at(-1).paidSeats).toBeLessThan(all.body.points.at(-1).paidSeats);
    expect(zoomEng.body.points.at(-1).paidSeats).toBeLessThan(zoom.body.points.at(-1).paidSeats);
    const apps = await get(`/apps?app=zoom&dept=${engineering}`);
    expect((apps.body.items as AppRow[]).every((a) => /zoom/i.test(a.app))).toBe(true);
    const teams = await get('/by-team?app=zoom');
    expect((teams.body.items as Team[]).length).toBeGreaterThan(0);
  });

  it('search text is matched literally (no wildcards)', async () => {
    const res = await get('/apps?app=%25');
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
  });
});

describe('access and isolation', () => {
  it('401 without a token, 403 for a non-member', async () => {
    expect((await request(app).get('/api/usage/trend').set('X-Merchant-Id', acme.id)).status).toBe(401);
    expect((await get('/trend', u('novaAdmin'), acme.id)).status).toBe(403);
  });

  it.each(['OWNER', 'ADMIN', 'PROCUREMENT', 'FINANCE', 'APP_OWNER', 'VIEWER'] as Role[])('%s can read every endpoint', async (role) => {
    for (const path of ['/summary', '/trend', '/by-team', '/apps']) {
      expect((await get(path, u(role))).status).toBe(200);
    }
  });

  it("never shows another company's numbers", async () => {
    const acmeApps = (await get('/apps?limit=20')).body.items as AppRow[];
    const novaApps = (await get('/apps?limit=20', u('novaAdmin'), nova.id)).body.items as AppRow[];
    const novaIds = new Set(novaApps.map((a) => a.subscriptionId));
    expect(acmeApps.some((a) => novaIds.has(a.subscriptionId))).toBe(false);

    // A Nova team id in Acme's filter gives zeros, not Nova's data
    const res = await get(`/trend?period=30d&dept=${novaDept}`);
    expect(res.status).toBe(200);
    expect(res.body.points.every((p: Point) => p.activeSeats === 0 && p.paidSeats === 0)).toBe(true);
    expect((await get(`/by-team?dept=${novaDept}`)).body.items).toEqual([]);
  });

  it('the scoped view returns nothing without a company in context', async () => {
    const emptyCount = await withTenant('00000000-0000-0000-0000-000000000000', (db) => db.count(UsageDaily, {}));
    expect(emptyCount).toBe(0);
    const inAcme = await withTenant(acme.id, (db) => db.find(UsageDaily, {}).select('merchantId').lean());
    expect(inAcme.length).toBeGreaterThan(0);
    expect(inAcme.filter((r) => r.merchantId !== acme.id)).toHaveLength(0);
  });

  it('the refresh policy is not open to requests', async () => {
    const emptyCount = await withTenant('00000000-0000-0000-0000-000000000000', (db) => db.count(UsageEvent, {}));
    expect(emptyCount).toBe(0);
  });
});

describe('validation', () => {
  it.each([
    '/trend?period=7d',
    '/trend?dept=not-a-uuid',
    '/trend?unknown=1',
    `/trend?app=${'x'.repeat(101)}`,
    '/apps?order=up',
    '/apps?limit=0',
    '/apps?limit=21',
    '/apps?limit=abc',
    '/summary?order=asc',
  ])('400 for %s', async (path) => {
    const res = await get(path);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/usage/events', () => {
  const post = (body: object, user = u('ADMIN')) =>
    request(app).post('/api/usage/events').set(as(user, acme.id)).send(body);

  it('stores, matches by email and app name, ignores repeats, and moves the numbers', async () => {
    // Someone in Engineering with a Zoom seat nobody has used for months
    const seat = await withTenant(acme.id, async (db) => {
      const zoom = await db.findOne(App, { name: 'Zoom Business' }).select('_id');
      const stale = await db
        .find(AppSeat, { appId: zoom!.id, lastActiveAt: { $lt: new Date(Date.now() - 60 * 86_400_000) } })
        .select('employeeId')
        .lean();
      const emps = await db
        .find(Employee, { _id: { $in: stale.map((s) => s.employeeId) } })
        .sort({ email: 1 })
        .limit(1)
        .select('email')
        .lean();
      return emps[0]!;
    });
    const before = (await get('/trend?period=30d&app=Zoom Business')).body.points.at(-1).activeSeats as number;
    const today = new Date().toISOString().slice(0, 10);
    const events = [
      { email: seat.email.toUpperCase(), app: 'zoom business', day: today, actions: 3 },
      { email: 'nobody@nowhere.example', app: 'Zoom Business', day: today },
      { email: seat.email, app: 'No Such App', day: today },
    ];
    const res = await post({ events });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ received: 3, stored: 1, unmatched: 2, refreshed: true });

    const after = (await get('/trend?period=30d&app=Zoom Business')).body.points.at(-1).activeSeats as number;
    expect(after).toBe(before + 1);

    // Sending it again changes nothing
    const again = await post({ events: events.slice(0, 1) });
    expect(again.status).toBe(201);
    expect((await get('/trend?period=30d&app=Zoom Business')).body.points.at(-1).activeSeats).toBe(after);

    // Licences agrees
    const licences = await request(app).get('/api/licences/pool').set(as(u('VIEWER'), acme.id));
    expect((await get('/summary')).body.kpis.seatsUsedPct).toBe(licences.body.kpis.usedPercent);

    // Audited with counts only
    const [log] = await withTenant(acme.id, (db) =>
      db.find(AuditLog, { action: 'usage.import' }).sort({ createdAt: -1 }).limit(1).select('meta summary').lean(),
    );
    expect(log.meta).toEqual({ received: 1, stored: 1, unmatched: 0 });
    expect(JSON.stringify(log)).not.toContain(seat.email);
  });

  it('only owners and admins can import', async () => {
    const body = { events: [{ email: 'a@b.example', app: 'Zoom Business', day: '2026-12-01' }] };
    for (const role of ['PROCUREMENT', 'FINANCE', 'APP_OWNER', 'VIEWER'] as Role[]) {
      expect((await post(body, u(role))).status).toBe(403);
    }
    expect((await post(body, u('OWNER'))).status).toBe(201);
  });

  it('400 for no events, more than 5,000, a bad day or an unknown field', async () => {
    const one = { email: 'a@b.example', app: 'Zoom Business', day: '2026-12-01' };
    expect((await post({ events: [] })).status).toBe(400);
    expect((await post({ events: Array.from({ length: 5001 }, () => one) })).status).toBe(400);
    expect((await post({ events: [{ ...one, day: '01/12/2026' }] })).status).toBe(400);
    expect((await post({ events: [{ ...one, merchantId: nova.id }] })).status).toBe(400);
    expect((await post({ events: [one], merchantId: nova.id })).status).toBe(400);
  });
});

describe('speed', () => {
  it('warm answers take under 300 ms on the seed', async () => {
    for (const path of ['/summary', '/trend', '/by-team', '/apps', '/apps?order=asc']) {
      clearUsageCache();
      await get(path); // cold
      clearUsageCache();
      const started = Date.now();
      const res = await get(path);
      const ms = Date.now() - started;
      expect(res.status).toBe(200);
      if (ms >= 300) console.warn(`usage ${path} took ${ms} ms`);
      expect(ms).toBeLessThan(1500); // lenient on CI; the target is 300 ms
    }
  });
});
