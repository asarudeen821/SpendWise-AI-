import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, Employee, Saving } from '../models';
import type { Role } from '../models/Membership';
import { bearer, cleanup, closeDb, createCompany, createUser, createVendor } from './helpers';

let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
let admin: Awaited<ReturnType<typeof createUser>>;
let viewer: Awaited<ReturnType<typeof createUser>>;
let novaAdmin: Awaited<ReturnType<typeof createUser>>;
const userIds: string[] = [];
const as = (user: { id: string }, merchantId: string) => ({ Authorization: bearer(user as never), 'X-Merchant-Id': merchantId });

beforeAll(async () => {
  acme = await createCompany('ov-acme');
  nova = await createCompany('ov-nova');
  const mk = async (merchantId: string, role: Role) => {
    const x = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(x.id);
    return x;
  };
  admin = await mk(acme.id, 'ADMIN');
  viewer = await mk(acme.id, 'VIEWER');
  novaAdmin = await mk(nova.id, 'ADMIN');

  await createVendor(acme.id, 'V1');
  await createVendor(acme.id, 'V2');
  await withTenant(acme.id, async (db) => {
    for (let i = 0; i < 5; i++) await db.create(Employee, { name: `P${i}`, email: `p${i}@ov.example` });
    await db.create(App, { name: 'A1', annualCost: 28000000, seatsPurchased: 100, seatsUsed: 82 });
    await db.create(App, { name: 'A2', annualCost: 400000, seatsPurchased: 100, seatsUsed: 82 });
    await db.create(App, { name: 'Retired', annualCost: 9999999, seatsPurchased: 500, seatsUsed: 0, status: 'RETIRED' }); // not counted
    await db.create(Saving, { type: 'UNUSED_SEATS', title: 'a', amount: 3000000 });
    await db.create(Saving, { type: 'UNUSED_SEATS', title: 'b', amount: 860000 });
    await db.create(Saving, { type: 'UNUSED_SEATS', title: 'c', amount: 100000, status: 'APPROVED' });
    await db.create(Saving, { type: 'UNUSED_SEATS', title: 'd', amount: 50000, status: 'IMPLEMENTED' });
    await db.create(Saving, { type: 'UNUSED_SEATS', title: 'e', amount: 777777, status: 'REJECTED' }); // not "found"
  });
  await withTenant(nova.id, async (db) => {
    await db.create(App, { name: 'Nova App', annualCost: 3820000, seatsPurchased: 10, seatsUsed: 1 });
    await db.create(Employee, { name: 'N', email: 'n@ov.example' });
  });
});
afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('GET /api/overview', () => {
  it("rolls up the company's numbers (retired apps and rejected savings excluded)", async () => {
    const res = await request(app).get('/api/overview').set(as(admin, acme.id));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      people: 5,
      apps: 2,
      vendors: 2,
      seats: { purchased: 200, used: 164, unused: 36, utilisationPct: 82 },
      spend: 28400000,
      spendFormatted: '₹2.84 Cr',
      savings: { found: 4010000, foundFormatted: '₹40.1 L', open: 3860000, approved: 100000, implemented: 50000 },
    });
  });

  it('any role may read', async () => {
    expect((await request(app).get('/api/overview').set(as(viewer, acme.id))).status).toBe(200);
  });

  it("RLS: each company only sees its own numbers", async () => {
    const res = await request(app).get('/api/overview').set(as(novaAdmin, nova.id));
    expect(res.body).toMatchObject({ people: 1, apps: 1, vendors: 0, spend: 3820000, spendFormatted: '₹38.2 L' });
    expect(res.body.savings).toMatchObject({ found: 0, foundFormatted: '₹0' });
    expect((await request(app).get('/api/overview').set(as(novaAdmin, acme.id))).status).toBe(403);
  });

  it('zeros (not NaN) for an empty company; 401 without a token; 400 without a company header', async () => {
    const co = await createCompany('ov-empty');
    const user = await createUser({ memberships: [{ merchantId: co.id, role: 'OWNER' }] });
    userIds.push(user.id);
    const res = await request(app).get('/api/overview').set(as(user, co.id));
    expect(res.body).toMatchObject({ people: 0, apps: 0, seats: { purchased: 0, utilisationPct: 0 }, spend: 0 });
    await cleanup([co.id], []);
    expect((await request(app).get('/api/overview').set('X-Merchant-Id', acme.id)).status).toBe(401);
    expect((await request(app).get('/api/overview').set('Authorization', bearer(admin))).status).toBe(400);
  });
});
