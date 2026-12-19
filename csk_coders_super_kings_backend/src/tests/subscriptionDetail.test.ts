import crypto from 'crypto';
import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, AppSeat, AuditLog, Contract, Department, Employee, Recommendation, SpendRecord, Subscription, UsageEvent } from '../models';
import type { Role } from '../models/Membership';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const u = {} as Record<'admin' | 'procurement' | 'finance' | 'viewer' | 'owner' | 'other' | 'novaAdmin', User>;
const userIds: string[] = [];
let subId: string;
let appId: string;
let otherSubId: string;
let cancelledSubId: string;
let novaSubId: string;
let designId: string;
let vendorId: string;
const people = {} as Record<'ann' | 'bob' | 'cara' | 'dev' | 'eli', string>;

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const get = (user: User, path: string, merchantId = acme.id) => request(app).get(`/api/subscriptions/${path}`).set(as(user, merchantId));
const patch = (user: User, id: string, body: object) => request(app).patch(`/api/subscriptions/${id}`).set(as(user)).send(body);
const create = async (user: User, name: string, over: Record<string, unknown> = {}, merchantId = acme.id) => {
  const res = await request(app).post('/api/subscriptions').set(as(user, merchantId)).send({
    name, vendor: `${name} Inc`, plan: 'Business', seatsPaid: 10, pricePerSeat: 1000, billingCycle: 'YEARLY', ...over,
  });
  expect(res.status).toBe(201);
  return res.body as { id: string; appId: string; vendor: { id: string } };
};
const audits = (entityId: string) => withTenant(acme.id, (db) => db.find(AuditLog, { entityId }).sort({ createdAt: 1 }));
const month = (monthsBack: number) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - monthsBack, 1)).toISOString().slice(0, 7);
};
const usedIn = (monthsBack: number, day = 10) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - monthsBack, day, 12)).toISOString().slice(0, 10);
};

beforeAll(async () => {
  acme = await createCompany('det-acme');
  nova = await createCompany('det-nova');
  const mk = async (merchantId: string, role: Role) => {
    const x = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(x.id);
    return x;
  };
  u.admin = await mk(acme.id, 'ADMIN');
  u.procurement = await mk(acme.id, 'PROCUREMENT');
  u.finance = await mk(acme.id, 'FINANCE');
  u.viewer = await mk(acme.id, 'VIEWER');
  u.owner = await mk(acme.id, 'APP_OWNER');
  u.other = await mk(acme.id, 'APP_OWNER');
  u.novaAdmin = await mk(nova.id, 'ADMIN');

  designId = (await withTenant(acme.id, (db) => db.create(Department, { name: 'Design' }))).id;
  const sub = await create(u.admin, 'Figma', { seatsPaid: 10, pricePerSeat: 1000, ownerUserId: u.owner.id, renewalDate: '2027-01-14' });
  subId = sub.id;
  appId = sub.appId;
  vendorId = sub.vendor.id;
  otherSubId = (await create(u.admin, 'Slack', { ownerUserId: u.other.id })).id;
  cancelledSubId = (await create(u.admin, 'Old tool')).id;
  await withTenant(acme.id, (db) => db.updateOne(Subscription, { _id: cancelledSubId }, { $set: { status: 'CANCELLED' } }));
  novaSubId = (await create(u.novaAdmin, 'Nova app', {}, nova.id)).id;

  // Five people with a seat on Figma
  const person = (name: string, extra: Record<string, unknown> = {}) =>
    withTenant(acme.id, (db) => db.create(Employee, { name, email: `${name.toLowerCase()}-${crypto.randomBytes(3).toString('hex')}@test.example`, departmentId: designId, ...extra }));
  const [ann, bob, cara, dev, eli] = await Promise.all([
    person('Ann'), person('Bob'), person('Cara'), person('Dev'),
    person('Eli', { status: 'INACTIVE', leftAt: '2026-10-20' }),
  ]);
  Object.assign(people, { ann: ann.id, bob: bob.id, cara: cara.id, dev: dev.id, eli: eli.id });
  const seat = (employeeId: string, lastActiveAt: Date | null) => withTenant(acme.id, (db) => db.create(AppSeat, { appId, employeeId, lastActiveAt }));
  await seat(ann.id, ago(2)); //      active
  await seat(bob.id, ago(29)); //     active: just inside 30 days
  await seat(cara.id, ago(45)); //    idle
  await seat(dev.id, null); //        idle: never used
  await seat(eli.id, ago(3)); //      left, even though used lately

  // Usage: Ann and Bob this month (Ann twice), Cara three months ago
  await withTenant(acme.id, (db) =>
    db.insertMany(UsageEvent, [
      { appId, employeeId: ann.id, day: usedIn(0, 1) },
      { appId, employeeId: ann.id, day: usedIn(0, 2) },
      { appId, employeeId: bob.id, day: usedIn(0, 1) },
      { appId, employeeId: cara.id, day: usedIn(3) },
      { appId, employeeId: ann.id, day: usedIn(3) },
    ]),
  );
  await withTenant(acme.id, (db) => db.updateOne(App, { _id: appId }, { $set: { seatsUsed: 2 } }));
  await withTenant(acme.id, (db) =>
    db.create(Contract, { vendorId, appId, reference: 'PO-1', startDate: '2026-01-15', endDate: '2027-01-14', value: 10_000, autoRenew: true }),
  );
});
afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('auth and ids', () => {
  it('401 without a token, 403 outside the company, 400 for a bad id', async () => {
    expect((await request(app).get(`/api/subscriptions/${subId}`)).status).toBe(401);
    expect((await get(u.novaAdmin, subId, acme.id)).status).toBe(403);
    expect((await get(u.admin, 'not-a-uuid')).status).toBe(400);
    expect((await get(u.admin, 'not-a-uuid/seats')).status).toBe(400);
  });

  it("404 for another company's id, on every endpoint, and for one that does not exist", async () => {
    for (const path of ['', '/usage', '/seats']) {
      expect((await get(u.novaAdmin, `${novaSubId}${path}`, nova.id)).status).toBe(200); // their own
      expect((await get(u.novaAdmin, `${subId}${path}`, nova.id)).status).toBe(404); // ours, from their company
      expect((await get(u.admin, `${novaSubId}${path}`)).status).toBe(404); // theirs, from ours
    }
    expect((await get(u.admin, crypto.randomUUID())).status).toBe(404);
    expect((await patch(u.novaAdmin, subId, { plan: 'Hacked' }).set(as(u.novaAdmin, nova.id))).status).toBe(404);
  });
});

describe('GET /api/subscriptions/:id', () => {
  it('has the numbers, the contract and what happened lately; any role can read it', async () => {
    const res = await get(u.viewer, subId);
    expect(res.status).toBe(200);
    expect(res.body.subscription).toMatchObject({ id: subId, name: 'Figma', plan: 'Business', seatsPaid: 10, yearlyCost: 10_000, renewalDate: '2027-01-14' });
    expect(res.body.kpis).toMatchObject({ yearlyCost: 10_000, seatsPaid: 10, seatsUsed30d: 2, costPerActiveUser: 5000, costPerActiveUserFormatted: '₹5,000' });
    expect(res.body.activity.length).toBeGreaterThanOrEqual(1);
    expect(res.body.activity.map((a: { action: string }) => a.action)).toContain('subscription.create');
    expect(res.body.activity[0]).toMatchObject({ at: expect.any(String), summary: expect.any(String) });
    expect(res.body.contract).toMatchObject({ reference: 'PO-1', vendor: 'Figma Inc', startDate: '2026-01-15', endDate: '2027-01-14', value: 10_000, autoRenew: true, daysToEnd: expect.any(Number) });
  });

  it('costPerActiveUser is null when nobody used it', async () => {
    const res = await get(u.admin, otherSubId);
    expect(res.body.kpis.seatsUsed30d).toBe(0);
    expect(res.body.kpis.costPerActiveUser).toBeNull();
    expect(res.body.contract).toBeNull();
  });
});

describe('GET /api/subscriptions/:id/usage', () => {
  it('has one entry per month, oldest first, and fills the gaps with 0', async () => {
    const res = await get(u.finance, `${subId}/usage?months=6`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { month: string }) => i.month)).toEqual([5, 4, 3, 2, 1, 0].map(month));
    const by = Object.fromEntries(res.body.items.map((i: { month: string; activeUsers: number }) => [i.month, i.activeUsers]));
    expect(by[month(0)]).toBe(2); // Ann (twice) and Bob: each person counts once
    expect(by[month(3)]).toBe(2); // Ann and Cara
    expect([by[month(1)], by[month(2)], by[month(4)], by[month(5)]]).toEqual([0, 0, 0, 0]);
    expect(res.body.seatsPaid).toBe(10);
  });

  it('months=12 gives twelve months ending this month, with this month counted', async () => {
    const res = await get(u.admin, `${subId}/usage?months=12`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(12);
    expect(res.body.items.map((i: { month: string }) => i.month)).toEqual(Array.from({ length: 12 }, (_, i) => month(11 - i)));
    expect(res.body.items[11]).toMatchObject({ month: month(0), activeUsers: 2 });
  });

  it('defaults to 12 months; an app with no events is all zeros; months must be 1 to 24', async () => {
    expect((await get(u.admin, `${subId}/usage`)).body.items).toHaveLength(12);
    const empty = await get(u.admin, `${otherSubId}/usage?months=3`);
    expect(empty.body.items).toHaveLength(3);
    expect(empty.body.items.every((i: { activeUsers: number }) => i.activeUsers === 0)).toBe(true);
    for (const m of ['0', '25', 'x']) expect((await get(u.admin, `${subId}/usage?months=${m}`)).status).toBe(400);
  });
});

describe('GET /api/subscriptions/:id/seats', () => {
  it('shows who holds a seat, A to Z, with team, last use and status', async () => {
    const res = await get(u.viewer, `${subId}/seats`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { name: string }) => i.name)).toEqual(['Ann', 'Bob', 'Cara', 'Dev', 'Eli']);
    expect(res.body.items[0]).toMatchObject({ personId: people.ann, team: 'Design', status: 'active', leftAt: null, lastUsedAt: expect.any(String) });
    expect(res.body.counts).toEqual({ active: 2, idle: 2, left: 1 });
  });

  it('active = used in the last 30 days; idle = 30+ days or never; left = left the company, even if used lately', async () => {
    const by = Object.fromEntries((await get(u.admin, `${subId}/seats`)).body.items.map((i: { name: string; status: string }) => [i.name, i.status]));
    expect(by).toEqual({ Ann: 'active', Bob: 'active', Cara: 'idle', Dev: 'idle', Eli: 'left' });
    const eli = (await get(u.admin, `${subId}/seats?status=left`)).body.items[0];
    expect(eli).toMatchObject({ name: 'Eli', status: 'left', leftAt: '2026-10-20' });
    const dev = (await get(u.admin, `${subId}/seats?status=idle`)).body.items.find((i: { name: string }) => i.name === 'Dev');
    expect(dev.lastUsedAt).toBeNull();
  });

  it('filters by status and pages with a cursor', async () => {
    const idle = await get(u.admin, `${subId}/seats?status=idle`);
    expect(idle.body.items.map((i: { name: string }) => i.name)).toEqual(['Cara', 'Dev']);
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 6; i++) {
      const res: request.Response = await get(u.admin, `${subId}/seats?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      seen.push(...res.body.items.map((x: { name: string }) => x.name));
      cursor = res.body.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toEqual(['Ann', 'Bob', 'Cara', 'Dev', 'Eli']);
  });

  it('400 for a bad status, limit or cursor', async () => {
    for (const q of ['status=gone', 'limit=0', 'limit=101', 'cursor=junk']) expect((await get(u.admin, `${subId}/seats?${q}`)).status).toBe(400);
  });
});

describe('PATCH /api/subscriptions/:id', () => {
  it('changes plan, seats and renewal, recalculates the cost, and audits each field with old and new', async () => {
    const res = await patch(u.procurement, subId, { plan: 'Enterprise', seatsPaid: 8, renewalDate: '2027-03-01' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ plan: 'Enterprise', seatsPaid: 8, yearlyCost: 8000, renewalDate: '2027-03-01' });
    const rows = (await audits(subId)).filter((a) => a.action === 'subscription.update');
    const byField = Object.fromEntries(rows.map((a) => [(a.meta as { field: string }).field, a.meta]));
    expect(byField.plan).toMatchObject({ from: 'Business', to: 'Enterprise' });
    expect(byField.seatsPaid).toMatchObject({ from: 10, to: 8 });
    expect(byField.renewalDate).toMatchObject({ from: '2027-01-14', to: '2027-03-01' });
    expect(rows.find((a) => a.summary.includes('seats paid'))!.summary).toBe('Changed seats paid of Figma from 10 to 8');
    const row = await withTenant(acme.id, (db) => db.findById(App, appId));
    expect(row).toMatchObject({ seatsPurchased: 8, renewalDate: '2027-03-01' });
    expect(row!.annualCost).toBe(8000);
  });

  it('changing the owner moves the app too, and tells the new owner', async () => {
    const res = await patch(u.admin, subId, { ownerUserId: u.other.id });
    expect(res.status).toBe(200);
    expect(res.body.owner.id).toBe(u.other.id);
    expect((await withTenant(acme.id, (db) => db.findById(App, appId)))!.ownerUserId).toBe(u.other.id);
    const change = (await audits(subId)).find((a) => (a.meta as { field?: string } | null)?.field === 'ownerUserId')!;
    expect(change.meta).toMatchObject({ from: u.owner.id, to: u.other.id });
    expect(change.summary).toContain('Test User'); // names, not ids, in the sentence
    await patch(u.admin, subId, { ownerUserId: u.owner.id }); // back, for the tests below
  });

  it('records nothing when nothing changes', async () => {
    const before = (await audits(subId)).length;
    expect((await patch(u.admin, subId, { plan: 'Enterprise', seatsPaid: 8 })).status).toBe(200);
    expect((await audits(subId)).length).toBe(before);
  });

  it('an app owner can change the renewal date of their own app and nothing else; never another their app', async () => {
    expect((await patch(u.owner, subId, { renewalDate: '2027-04-01' })).status).toBe(200);
    const blocked = await patch(u.owner, subId, { plan: 'Free' });
    expect(blocked.status).toBe(403);
    expect((await patch(u.owner, subId, { seatsPaid: 3 })).status).toBe(403);
    expect((await patch(u.owner, subId, { ownerUserId: u.owner.id })).status).toBe(403);
    expect((await patch(u.owner, otherSubId, { renewalDate: '2027-05-01' })).status).toBe(403);
    expect((await get(u.admin, subId)).body.subscription.plan).toBe('Enterprise');
  });

  it('viewers and finance get 403', async () => {
    for (const who of [u.viewer, u.finance]) expect((await patch(who, subId, { plan: 'X' })).status).toBe(403);
  });

  it('400 for an empty body, an unknown field, bad values, or an owner from another company', async () => {
    expect((await patch(u.admin, subId, {})).status).toBe(400);
    expect((await patch(u.admin, subId, { yearlyCost: 1 })).status).toBe(400);
    expect((await patch(u.admin, subId, { merchantId: nova.id })).status).toBe(400);
    expect((await patch(u.admin, subId, { seatsPaid: 0 })).status).toBe(400);
    expect((await patch(u.admin, subId, { renewalDate: 'soon' })).status).toBe(400);
    const bad = await patch(u.admin, subId, { ownerUserId: u.novaAdmin.id });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.ownerUserId).toBeDefined();
  });

  it('returns the updated row with formatted money', async () => {
    const res = await patch(u.admin, subId, { seatsPaid: 12 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: subId, seatsPaid: 12, yearlyCost: 12000, yearlyCostFormatted: '₹12,000', pricePerSeatFormatted: '₹1,000' });
    await patch(u.admin, subId, { seatsPaid: 8 }); // back, for the tests below
  });

  it('status: active -> cancelling -> active, each audited with old and new', async () => {
    const down = await patch(u.procurement, subId, { status: 'CANCELLING' });
    expect(down.status).toBe(200);
    expect(down.body.status).toBe('CANCELLING');
    const up = await patch(u.procurement, subId, { status: 'ACTIVE' });
    expect(up.body.status).toBe('ACTIVE');
    const rows = (await audits(subId)).filter((a) => (a.meta as { field?: string } | null)?.field === 'status');
    expect(rows.map((a) => a.meta)).toEqual([
      expect.objectContaining({ from: 'ACTIVE', to: 'CANCELLING' }),
      expect.objectContaining({ from: 'CANCELLING', to: 'ACTIVE' }),
    ]);
    expect(rows[0]!.summary).toBe('Changed status of Figma from active to cancelling');
  });

  it('status: cancelled is final, and retires the app', async () => {
    const id = (await create(u.admin, 'Throwaway')).id;
    const res = await patch(u.admin, id, { status: 'CANCELLED' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('CANCELLED');
    const row = await withTenant(acme.id, (db) => db.findById(Subscription, id));
    expect((await withTenant(acme.id, (db) => db.findById(App, row!.appId)))!.status).toBe('RETIRED');
    const again = await patch(u.admin, id, { status: 'ACTIVE' });
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('SUBSCRIPTION_CANCELLED');
  });

  it('status: only the three words are accepted, a not-approved app cannot be changed here, and only admins and procurement may', async () => {
    expect((await patch(u.admin, subId, { status: 'NOT_APPROVED' })).status).toBe(400);
    expect((await patch(u.admin, subId, { status: 'paused' })).status).toBe(400);
    const id = (await create(u.admin, 'Unapproved')).id;
    await withTenant(acme.id, (db) => db.updateOne(Subscription, { _id: id }, { $set: { status: 'NOT_APPROVED' } }));
    const blocked = await patch(u.admin, id, { status: 'ACTIVE' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe('SUBSCRIPTION_NOT_APPROVED');
    expect((await patch(u.owner, subId, { status: 'CANCELLING' })).status).toBe(403); // an app owner changes the renewal date only
    expect((await patch(u.finance, subId, { status: 'CANCELLING' })).status).toBe(403);
    expect((await patch(u.viewer, subId, { status: 'CANCELLING' })).status).toBe(403);
  });

  it('department: changes it, audits it by name, and refuses a department from another company', async () => {
    const res = await patch(u.admin, subId, { departmentId: designId });
    expect(res.status).toBe(200);
    expect(res.body.department).toMatchObject({ id: designId, name: 'Design' });
    const row = (await audits(subId)).find((a) => (a.meta as { field?: string } | null)?.field === 'departmentId')!;
    expect(row.summary).toBe('Changed department of Figma from none to Design');
    const novaDept = (await withTenant(nova.id, (db) => db.create(Department, { name: 'Nova team' }))).id;
    const bad = await patch(u.admin, subId, { departmentId: novaDept });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.departmentId).toBeDefined();
    expect((await patch(u.owner, subId, { departmentId: designId })).status).toBe(403);
    await patch(u.admin, subId, { departmentId: null }); // back, for the tests below
  });

  it('422 for a cancelled subscription', async () => {
    const res = await patch(u.admin, cancelledSubId, { plan: 'Back' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('SUBSCRIPTION_CANCELLED');
  });
});

describe('what the page needs besides the numbers', () => {
  it('detail has what was paid so far and the idea that is waiting', async () => {
    await withTenant(acme.id, (db) =>
      db.insertMany(SpendRecord, [
        { appId, amount: 500, periodStart: '2026-04-01' },
        { appId, amount: 700, periodStart: '2026-05-01' },
      ]),
    );
    await withTenant(acme.id, (db) =>
      db.create(Recommendation, {
        appId, rule: 1, action: 'REDUCE_QUANTITY', title: 'Remove 3 unused seats', reason: 'r', evidence: ['a', 'b'], yearlySaving: 3000,
        ownerUserId: u.owner.id, fingerprint: 'det-top',
      }),
    );
    const res = await get(u.viewer, subId);
    expect(res.body.spend).toMatchObject({ total: 1200, invoices: 2, since: '2026-04-01' });
    expect(res.body.ideas).toMatchObject({ count: 1, amount: 3000, top: { title: 'Remove 3 unused seats', status: 'OPEN', yearlySaving: 3000 } });
    expect((await get(u.admin, otherSubId)).body.ideas).toMatchObject({ count: 0, top: null });
  });

  it('the first page of seats lists people without a seat; later pages do not', async () => {
    await withTenant(acme.id, (db) => db.create(Employee, { name: 'Fay', email: `fay-${crypto.randomBytes(3).toString('hex')}@test.example`, departmentId: designId }));
    const first = await get(u.admin, `${subId}/seats?limit=2`);
    const names = first.body.candidates.map((c: { name: string }) => c.name);
    expect(names).toContain('Fay');
    expect(names).not.toContain('Ann'); // already has a seat
    expect(names).not.toContain('Eli'); // left
    expect(first.body.candidates[0]).toMatchObject({ id: expect.any(String), team: expect.anything() });
    expect((await get(u.admin, `${subId}/seats?limit=2&cursor=${first.body.nextCursor}`)).body.candidates).toEqual([]);
  });
});

describe('PATCH /api/subscriptions/:id/seats/:seatId (give the seat to someone else)', () => {
  const reassign = (user: User, id: string, seatId: string, body: object) =>
    request(app).patch(`/api/subscriptions/${id}/seats/${seatId}`).set(as(user)).send(body);
  const seatOf = async (name: string) => (await get(u.admin, `${subId}/seats?limit=100`)).body.items.find((i: { name: string }) => i.name === name);
  const personNamed = (name: string) => withTenant(acme.id, (db) => db.findOne(Employee, { name })).then((e) => e!.id);

  it('moves the seat, which then shows as idle until they use it, and audits it', async () => {
    const cara = await seatOf('Cara');
    const fay = await personNamed('Fay');
    const res = await reassign(u.procurement, subId, cara.seatId, { personId: fay });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ seatId: cara.seatId, personId: fay, name: 'Fay', status: 'idle', lastUsedAt: null });
    expect((await seatOf('Cara'))).toBeUndefined();
    const log = (await audits(subId)).find((a) => a.action === 'subscription.seat_reassign')!;
    expect(log.meta).toMatchObject({ seatId: cara.seatId, from: people.cara, to: fay });
  });

  it('409 when they already have a seat, 400 for someone who left, 404 for a seat of another app', async () => {
    const ann = await seatOf('Ann');
    expect((await reassign(u.admin, subId, ann.seatId, { personId: people.bob })).status).toBe(409);
    expect((await reassign(u.admin, subId, ann.seatId, { personId: people.eli })).status).toBe(400);
    expect((await reassign(u.admin, otherSubId, ann.seatId, { personId: await personNamed('Fay') })).status).toBe(404);
    expect((await reassign(u.admin, subId, ann.seatId, { personId: 'x' })).status).toBe(400);
    expect((await reassign(u.admin, subId, ann.seatId, { personId: crypto.randomUUID(), extra: 1 })).status).toBe(400);
  });

  it('viewers and finance get 403; an app owner only on their own app', async () => {
    const ann = await seatOf('Ann');
    const fay = await personNamed('Fay');
    for (const who of [u.viewer, u.finance]) expect((await reassign(who, subId, ann.seatId, { personId: fay })).status).toBe(403);
    expect((await reassign(u.other, subId, ann.seatId, { personId: fay })).status).toBe(403);
  });
});

describe('POST /api/subscriptions/:id/suggestion/withdraw', () => {
  const withdraw = (user: User, id: string) => request(app).post(`/api/subscriptions/${id}/suggestion/withdraw`).set(as(user)).send({});
  const send = async () => {
    const rec = await withTenant(acme.id, (db) => db.findOne(Recommendation, { fingerprint: 'det-top' }));
    const res = await request(app).post('/api/approvals').set(as(u.admin)).send({ recommendationIds: [rec!.id] });
    expect(res.status).toBe(201);
    return { rec: rec!, approvalId: res.body.approvals[0].id as string };
  };

  it('takes the idea back while nobody has decided: the approval goes, the idea is open again, and it is audited', async () => {
    const { rec, approvalId } = await send();
    expect((await get(u.viewer, subId)).body.ideas.top.status).toBe('IN_APPROVAL');
    const res = await withdraw(u.admin, subId);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ approval: 'NONE' });
    expect((await withTenant(acme.id, (db) => db.findById(Recommendation, rec.id)))!.status).toBe('OPEN');
    expect((await request(app).get(`/api/approvals/${approvalId}`).set(as(u.admin))).status).toBe(404);
    expect((await audits(approvalId)).map((a) => a.action)).toContain('approval.withdraw');
    expect((await withdraw(u.admin, subId)).status).toBe(422); // nothing left to withdraw
  });

  it('422 once someone has decided, and viewers get 403', async () => {
    const { approvalId } = await send();
    expect((await withdraw(u.viewer, subId)).status).toBe(403);
    expect((await request(app).post(`/api/approvals/${approvalId}/approve`).set(as(u.owner)).send({})).status).toBe(200);
    const res = await withdraw(u.admin, subId);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('ALREADY_DECIDED');
  });
});
