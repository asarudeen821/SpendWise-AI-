import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, AppSeat, AuditLog, Employee, Saving, SeatRequest } from '../models';
import type { Role } from '../models/Membership';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const u = {} as Record<'admin' | 'procurement' | 'finance' | 'viewer' | 'novaAdmin', User>;
const userIds: string[] = [];
let zoom: App; // paid 10, 6 given (3 used, 3 idle), nobody waiting
let figma: App; // paid 6, 4 given and used, 2 not given, 3 waiting
let novaApp: App; // another company's app: never reachable from Acme
let people: Employee[];

const DAY = 24 * 3600 * 1000;
const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const pool = (user: User, query = '') => request(app).get(`/api/licences/pool${query}`).set(as(user));
const reassign = (user: User, appId: string, body: object) =>
  request(app).post(`/api/licences/${appId}/reassign`).set(as(user)).send(body);
const row = (res: request.Response, id: string) => res.body.items.find((i: { id: string }) => i.id === id);
const openRequests = (appId: string) =>
  withTenant(acme.id, (db) => db.count(SeatRequest, { appId, status: 'OPEN' }));
const seatCount = (appId: string) => withTenant(acme.id, (db) => db.count(AppSeat, { appId }));

beforeAll(async () => {
  acme = await createCompany('lic-acme');
  nova = await createCompany('lic-nova');
  const mk = async (merchantId: string, role: Role) => {
    const x = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(x.id);
    return x;
  };
  u.admin = await mk(acme.id, 'ADMIN');
  u.procurement = await mk(acme.id, 'PROCUREMENT');
  u.finance = await mk(acme.id, 'FINANCE');
  u.viewer = await mk(acme.id, 'VIEWER');
  u.novaAdmin = await mk(nova.id, 'ADMIN');

  await withTenant(acme.id, async (db) => {
    people = [];
    for (let i = 0; i < 12; i++) people.push(await db.create(Employee, { name: `Person ${i}`, email: `lic${i}@test.example` }));
    zoom = await db.create(App, { name: 'Zoom', seatsPurchased: 10, seatsUsed: 6, annualCost: 1000 });
    figma = await db.create(App, { name: 'Figma', seatsPurchased: 6, seatsUsed: 4, annualCost: 600 });
    for (let i = 0; i < 6; i++) {
      await db.create(AppSeat, { appId: zoom.id, employeeId: people[i].id, lastActiveAt: new Date(Date.now() - (i < 3 ? 2 : 60) * DAY) });
    }
    for (let i = 0; i < 4; i++) {
      await db.create(AppSeat, { appId: figma.id, employeeId: people[i].id, lastActiveAt: new Date(Date.now() - DAY) });
    }
    for (const i of [8, 9, 10]) {
      await db.create(SeatRequest, { appId: figma.id, employeeId: people[i].id, createdAt: new Date(Date.now() - (11 - i) * 1000) });
    }
  });
  // Another company with its own app that must never show up
  novaApp = await withTenant(nova.id, (db) => db.create(App, { name: 'Nova Secret', seatsPurchased: 99 }));
});
afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('auth + tenant gate', () => {
  it('401 / 400 / 403', async () => {
    expect((await request(app).get('/api/licences/pool').set('X-Merchant-Id', acme.id)).status).toBe(401);
    expect((await request(app).get('/api/licences/pool').set('Authorization', bearer(u.admin))).status).toBe(400);
    expect((await request(app).get('/api/licences/pool').set(as(u.novaAdmin, acme.id))).status).toBe(403);
  });
});

describe('GET /api/licences/pool', () => {
  it('adds up per app and for the company; every role may read', async () => {
    const res = await pool(u.viewer);
    expect(res.status).toBe(200);
    expect(row(res, zoom.id)).toMatchObject({ name: 'Zoom', paid: 10, assigned: 6, active30d: 3, idle: 3, unassigned: 4, waiting: 0 });
    expect(row(res, figma.id)).toMatchObject({ paid: 6, assigned: 4, active30d: 4, idle: 0, unassigned: 2, waiting: 3 });
    expect(res.body.kpis).toMatchObject({ apps: 2, paid: 16, assigned: 10, used: 7, unassigned: 6 });
    expect(res.body.kpis.unassignedValue).toBe(600); // 4 x 100 + 2 x 100
    expect(res.body.kpis.unassignedValueFormatted).toBe('₹600');
  });

  it('every app obeys paid = assigned + unassigned and assigned = used + idle', async () => {
    const { body } = await pool(u.admin);
    for (const i of body.items) {
      expect(i.assigned + i.unassigned).toBe(i.paid);
      expect(i.active30d + i.idle).toBe(i.assigned);
    }
  });

  it('picks the best next step', async () => {
    const res = await pool(u.admin);
    expect(row(res, figma.id).bestNextStep).toEqual({ kind: 'GIVE_TO_WAITING', count: 2 }); // 3 waiting, 2 free
    expect(row(res, zoom.id).bestNextStep).toEqual({ kind: 'SEE_IDLE', count: 3 }); // 4 not given is below the 5 needed for a reduce idea
  });

  it('filters to apps with unassigned or many idle seats', async () => {
    const un = await pool(u.admin, '?filter=unassigned');
    expect(un.body.items.map((i: { id: string }) => i.id).sort()).toEqual([figma.id, zoom.id].sort());
    const idle = await pool(u.admin, '?filter=idle');
    expect(idle.body.items.map((i: { id: string }) => i.id)).toEqual([zoom.id]);
    expect(un.body.kpis.paid).toBe(16); // the totals ignore the filter
  });

  it("does not show another company's apps (RLS)", async () => {
    const res = await pool(u.admin);
    expect(res.body.items.some((i: { name: string }) => i.name === 'Nova Secret')).toBe(false);
    const own = await request(app).get('/api/licences/pool').set(as(u.novaAdmin, nova.id));
    expect(own.body.items.map((i: { name: string }) => i.name)).toEqual(['Nova Secret']);
  });

  it('400 on an unknown filter', async () => {
    const res = await pool(u.admin, '?filter=bogus');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/licences/:subscriptionId/reassign', () => {
  it('403 for roles that cannot manage seats; 404 / 400 for a bad id or count', async () => {
    expect((await reassign(u.viewer, figma.id, { count: 1 })).status).toBe(403);
    expect((await reassign(u.finance, figma.id, { count: 1 })).status).toBe(403);
    expect((await reassign(u.admin, '3b9a9f2e-0000-4000-8000-000000000000', { count: 1 })).status).toBe(404);
    expect((await reassign(u.admin, 'not-a-uuid', { count: 1 })).status).toBe(400);
    expect((await reassign(u.admin, figma.id, { count: 0 })).status).toBe(400);
    expect((await reassign(u.admin, figma.id, { count: 1.5 })).status).toBe(400);
    expect((await reassign(u.admin, figma.id, { count: 1, extra: true })).status).toBe(400);
  });

  it("another company's app is invisible (404)", async () => {
    const res = await request(app).post(`/api/licences/${figma.id}/reassign`).set(as(u.novaAdmin, nova.id)).send({ count: 1 });
    expect(res.status).toBe(404);
  });

  it('422 when nobody is waiting, or more seats are asked for than can be given', async () => {
    const none = await reassign(u.admin, zoom.id, { count: 1 });
    expect(none.status).toBe(422);
    expect(none.body.error.code).toBe('NO_ONE_WAITING');
    const tooMany = await reassign(u.admin, figma.id, { count: 3 }); // 3 waiting but only 2 seats free
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error.code).toBe('TOO_MANY_SEATS');
    expect(await seatCount(figma.id)).toBe(4);
    expect(await openRequests(figma.id)).toBe(3);
  });

  it('gives unassigned seats to the oldest requests first, closes them and audits it', async () => {
    const res = await reassign(u.procurement, figma.id, { count: 2 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ given: 2, fromUnassigned: 2, reclaimed: 0, stillWaiting: 1 });
    expect(res.body.item).toMatchObject({ paid: 6, assigned: 6, unassigned: 0, waiting: 1 });
    expect(await seatCount(figma.id)).toBe(6);
    expect(await openRequests(figma.id)).toBe(1);
    // the oldest two were served; the newest is still waiting
    const open = await withTenant(acme.id, (db) => db.find(SeatRequest, { appId: figma.id, status: 'OPEN' }));
    expect(open.map((r) => r.employeeId)).toEqual([people[10].id]);
    const logs = await withTenant(acme.id, (db) => db.find(AuditLog, { entityId: figma.id, action: 'licence.reassign' }));
    expect(logs).toHaveLength(1);
  });

  it('then takes back unused seats, and never holds more seats than are paid for', async () => {
    // Figma is full (6 of 6); the two new seats have not been used yet, so they count as idle
    const res = await reassign(u.admin, figma.id, { count: 1 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ given: 1, fromUnassigned: 0, reclaimed: 1, stillWaiting: 0 });
    expect(await seatCount(figma.id)).toBe(6); // still not above paid
    expect(await openRequests(figma.id)).toBe(0);
    const row2 = await withTenant(acme.id, (db) => db.findById(App, figma.id));
    expect(row2!.seatsUsed).toBeLessThanOrEqual(row2!.seatsPurchased);
  });

  it('marks a request as served without a new seat when the person already has one', async () => {
    await withTenant(acme.id, (db) => db.create(SeatRequest, { appId: zoom.id, employeeId: people[0].id })); // already holds a Zoom seat
    const res = await reassign(u.admin, zoom.id, { count: 1 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ given: 1, fromUnassigned: 0, reclaimed: 0, stillWaiting: 0 });
    expect(await seatCount(zoom.id)).toBe(6);
  });
});

describe('POST /api/recommendations (reduce quantity)', () => {
  const post = (user: User, body: object) => request(app).post('/api/recommendations').set(as(user)).send(body);

  it('creates a Savings idea worth the seats given up', async () => {
    const res = await post(u.admin, { kind: 'REDUCE_QUANTITY', appId: zoom.id, count: 4 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ title: 'Reduce Zoom by 4 seats', status: 'OPEN', amount: 400, app: { id: zoom.id, name: 'Zoom' } });
    const saved = await withTenant(acme.id, (db) => db.findById(Saving, res.body.id));
    expect(saved).not.toBeNull();
    const list = await request(app).get('/api/savings').set(as(u.viewer));
    expect(list.body.items.some((s: { id: string }) => s.id === res.body.id)).toBe(true);
  });

  it('409 for the same idea twice, 422 for more seats than can be given up, 400 / 403 / 404', async () => {
    expect((await post(u.admin, { kind: 'REDUCE_QUANTITY', appId: zoom.id, count: 4 })).status).toBe(409);
    expect((await post(u.admin, { kind: 'REDUCE_QUANTITY', appId: zoom.id, count: 99 })).status).toBe(422);
    expect((await post(u.admin, { kind: 'REDUCE_QUANTITY', appId: zoom.id, count: 0 })).status).toBe(400);
    expect((await post(u.admin, { kind: 'SOMETHING_ELSE', appId: zoom.id, count: 1 })).status).toBe(400);
    expect((await post(u.viewer, { kind: 'REDUCE_QUANTITY', appId: zoom.id, count: 1 })).status).toBe(403);
    expect((await post(u.admin, { kind: 'REDUCE_QUANTITY', appId: '3b9a9f2e-0000-4000-8000-000000000000', count: 1 })).status).toBe(404);
  });

  it('answers with the whole saving, and records it in the audit log (ids and amounts only)', async () => {
    const res = await post(u.procurement, { kind: 'REDUCE_QUANTITY', appId: zoom.id, count: 1 });
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(
      ['amount', 'amountFormatted', 'app', 'createdAt', 'decidedAt', 'decidedBy', 'decisionNote', 'id', 'status', 'title', 'type', 'updatedAt'],
    );
    expect(res.body).toMatchObject({ type: 'UNUSED_SEATS', title: 'Reduce Zoom by 1 seat', amount: 100, amountFormatted: '₹100', decidedBy: null });
    const log = await withTenant(acme.id, (db) =>
      db.findOne(AuditLog, { action: 'saving.create', entityId: res.body.id }));
    expect(log).not.toBeNull();
    expect(log!.meta).toEqual({ kind: 'REDUCE_QUANTITY', appId: zoom.id, count: 1, amount: 100 });
  });

  it('403 for a viewer, and for finance (only the roles that manage seats can add these ideas)', async () => {
    for (const who of [u.viewer, u.finance]) {
      const res = await post(who, { kind: 'REDUCE_QUANTITY', appId: figma.id, count: 1 });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBeDefined();
    }
    const made = await withTenant(acme.id, (db) => db.count(Saving, { appId: figma.id }));
    expect(made).toBe(0);
  });

  it("404 for another company's app, and nothing is saved there", async () => {
    const res = await post(u.admin, { kind: 'REDUCE_QUANTITY', appId: novaApp.id, count: 1 });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    const novaSavings = await withTenant(nova.id, (db) => db.count(Saving, { appId: novaApp.id }));
    expect(novaSavings).toBe(0);
  });

  it('400 for a count of 0, naming the field', async () => {
    const res = await post(u.admin, { kind: 'REDUCE_QUANTITY', appId: figma.id, count: 0 });
    expect(res.status).toBe(400);
    expect(res.body.error.fields).toEqual({ count: 'Reduce by at least 1 seat' });
  });
});
