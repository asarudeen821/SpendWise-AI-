import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, AppSeat, AuditLog, Employee, Notification, Subscription } from '../models';
import type { Role } from '../models/Membership';
import { applyConnectorSubscription } from '../services/manualEntry.service';
import { syncFromApps } from '../services/subscriptions.service';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
let admin: Awaited<ReturnType<typeof createUser>>;
let procurement: Awaited<ReturnType<typeof createUser>>;
let viewer: Awaited<ReturnType<typeof createUser>>;
let novaAdmin: Awaited<ReturnType<typeof createUser>>;
const userIds: string[] = [];
let novaSubId = '';

const as = (u: Awaited<ReturnType<typeof createUser>>, merchantId: string) => ({ Authorization: bearer(u), 'X-Merchant-Id': merchantId });

const miro = { name: 'Miro Business', vendor: 'Miro Inc.', seats: 118, price: 900, cycle: 'yearly', currency: 'INR', renewalDate: '28 Feb 2027' };

beforeAll(async () => {
  acme = await createCompany('man-acme');
  nova = await createCompany('man-nova');
  const mk = async (merchantId: string, role: Role) => {
    const u = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(u.id);
    return u;
  };
  admin = await mk(acme.id, 'ADMIN');
  procurement = await mk(acme.id, 'PROCUREMENT');
  viewer = await mk(acme.id, 'VIEWER');
  novaAdmin = await mk(nova.id, 'ADMIN');
  await withTenant(nova.id, async (db) => {
    const a = await db.create(App, { name: 'Nova Tool', annualCost: 5000, seatsPurchased: 5 });
    await syncFromApps(db);
    const sub = await db.findOne(Subscription, { appId: a.id });
    novaSubId = sub?.id ?? '';
  });
});

afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('POST /api/manual/subscription', () => {
  it('rejects 31/02/2027 with a field error', async () => {
    const res = await request(app).post('/api/manual/subscription').set(as(admin, acme.id)).send({ fields: { ...miro, renewalDate: '31/02/2027' } });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.renewalDate).toMatch(/real date/i);
  });

  it('rejects a renewal before the start, a zero price and a currency the company does not use', async () => {
    const res = await request(app).post('/api/manual/subscription').set(as(admin, acme.id))
      .send({ fields: { ...miro, startDate: '1 Mar 2027', price: 0, currency: 'JPY' } });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(['renewalDate', 'price', 'currency']));
  });

  it('creates, then answers 409 for a duplicate, then merges only the given fields', async () => {
    const first = await request(app).post('/api/manual/subscription').set(as(procurement, acme.id)).send({ fields: miro });
    expect(first.status).toBe(201);
    const id = first.body.id as string;
    await withTenant(acme.id, async (db) => {
      const sub = await db.findById(Subscription, id);
      expect(sub?.source).toBe('MANUAL');
      expect(sub?.createdBy).toBe(procurement.id);
    });

    const dup = await request(app).post('/api/manual/subscription').set(as(admin, acme.id)).send({ fields: { name: 'Miro', vendor: 'Miro Inc.', seats: 130, price: 900, cycle: 'yearly', renewalDate: '28 Feb 2027' } });
    expect(dup.status).toBe(409);
    expect(dup.body.duplicate.id).toBe(id);

    const merged = await request(app).post('/api/manual/subscription').set(as(admin, acme.id))
      .send({ fields: { name: 'Miro', vendor: 'Miro Inc.', seats: 130, price: 900, cycle: 'yearly', renewalDate: '28 Feb 2027' }, duplicateAction: 'merge' });
    expect(merged.status).toBe(200);
    expect(merged.body.action).toBe('merged');
    await withTenant(acme.id, async (db) => {
      const sub = await db.findById(Subscription, id);
      expect(sub?.seatsPaid).toBe(130);
      expect(sub?.pricePerSeat).toBe(900);
      const log = await db.find(AuditLog, { entityId: id });
      expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['MANUAL_CREATE', 'MANUAL_MERGE']));
    });
  });

  it('the check endpoint writes nothing and reports the yearly cost', async () => {
    const res = await request(app).post('/api/manual/subscription/check').set(as(admin, acme.id)).send({ fields: { name: 'Figma', vendor: 'Figma', seats: 10, price: 1000, cycle: 'monthly', renewalDate: '1 Mar 2027' } });
    expect(res.status).toBe(200);
    expect(res.body.derived.yearlyCost).toBe(120000);
    expect(res.body.checks.map((c: { name: string }) => c.name)).toEqual(expect.arrayContaining(['Right company', 'Dates valid', 'Price present', 'Duplicates']));
    await withTenant(acme.id, async (db) => {
      expect(await db.count(App, { name: 'Figma' })).toBe(0);
    });
  });
});

describe('employee', () => {
  it('warns "Still holds seats" for a leaver who holds 4 seats', async () => {
    let email = 'leaver@acme.test';
    await withTenant(acme.id, async (db) => {
      const emp = await db.create(Employee, { name: 'Lee Aver', email, status: 'ACTIVE' });
      const apps = await Promise.all([1, 2, 3, 4].map((i) => db.create(App, { name: `Seat app ${i}`, annualCost: 1000, seatsPurchased: 1 })));
      for (const a of apps) await db.create(AppSeat, { appId: a.id, employeeId: emp.id });
    });
    const res = await request(app).post('/api/manual/employee/check').set(as(admin, acme.id))
      .send({ fields: { fullName: 'Lee Aver', workEmail: email, status: 'left', leavingDate: '1 Dec 2026' } });
    expect(res.status).toBe(200);
    const seats = res.body.checks.find((c: { name: string }) => c.name === 'Still holds seats');
    expect(seats.state).toBe('WARN');
    expect(seats.note).toMatch(/4 seats/);
    expect(res.body.derived.seatsHeld).toBe(4);
  });

  it('LEFT without a leaving date is a field error', async () => {
    const res = await request(app).post('/api/manual/employee').set(as(admin, acme.id)).send({ fields: { fullName: 'New Leaver', workEmail: 'nl@acme.test', status: 'left' } });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.leavingDate).toBeDefined();
  });
});

describe('roles and company isolation', () => {
  it('a VIEWER gets 403; PROCUREMENT cannot add employees', async () => {
    expect((await request(app).post('/api/manual/subscription').set(as(viewer, acme.id)).send({ fields: miro })).status).toBe(403);
    expect((await request(app).post('/api/manual/employee/check').set(as(procurement, acme.id)).send({ fields: { fullName: 'A B', workEmail: 'ab@acme.test' } })).status).toBe(403);
    expect((await request(app).post('/api/manual/subscription').send({ fields: miro })).status).toBe(401);
  });

  it("another company's subscription id is 404 when setting prices", async () => {
    const res = await request(app).patch('/api/subscriptions/prices').set(as(admin, acme.id)).send([{ id: novaSubId, pricePerSeat: 100, billingCycle: 'monthly' }]);
    expect(res.status).toBe(404);
  });
});

describe('missing prices', () => {
  it('lists unpriced rows and sets them in one go', async () => {
    await withTenant(acme.id, async (db) => {
      await db.create(App, { name: 'Unpriced', annualCost: 0, seatsPurchased: 3 });
    });
    const list = await request(app).get('/api/subscriptions/missing-prices').set(as(admin, acme.id));
    expect(list.status).toBe(200);
    const row = list.body.items.find((i: { app: string }) => i.app === 'Unpriced');
    expect(row).toBeDefined();
    const set = await request(app).patch('/api/subscriptions/prices').set(as(admin, acme.id)).send([{ id: row.id, pricePerSeat: 250, billingCycle: 'monthly' }]);
    expect(set.status).toBe(200);
    expect(set.body.saved).toBe(1);
    const after = await request(app).get('/api/subscriptions/missing-prices').set(as(admin, acme.id));
    expect(after.body.items.find((i: { app: string }) => i.app === 'Unpriced')).toBeUndefined();
  });
});

describe('catalogue', () => {
  it('suggests up to 8 apps', async () => {
    const res = await request(app).get('/api/catalogue/apps?q=mir').set(as(viewer, acme.id));
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeLessThanOrEqual(8);
    expect(res.body.items[0]).toMatchObject({ name: expect.stringMatching(/miro/i) });
  });
});

describe('connector precedence', () => {
  it('overwrites a manual subscription and tells whoever added it', async () => {
    await request(app).post('/api/manual/subscription').set(as(procurement, acme.id)).send({ fields: { name: 'Loom', vendor: 'Loom', seats: 10, price: 500, cycle: 'yearly', renewalDate: '1 Jun 2027' } });
    await withTenant(acme.id, async (db) => {
      expect(await applyConnectorSubscription(db, 'Tally', { name: 'Loom', seatsPaid: 25 })).toBe(true);
      const a = await db.findOne(App, { name: 'Loom' });
      const sub = await db.findOne(Subscription, { appId: a?.id });
      expect(sub?.seatsPaid).toBe(25);
      expect(sub?.source).toBe('INTEGRATION');
      expect(await db.count(Notification, { userId: procurement.id })).toBeGreaterThan(0);
    });
  });
});
