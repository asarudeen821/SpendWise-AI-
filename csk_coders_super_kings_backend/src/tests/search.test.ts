import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, Contract, Department, Employee, Subscription, Vendor } from '../models';
import type { Role } from '../models/Membership';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type TestUser = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const u = {} as Record<'admin' | 'viewer' | 'novaAdmin', TestUser>;
const userIds: string[] = [];
const acmeIds = {} as Record<'sub' | 'vendor' | 'kavya' | 'contract', string>;
const novaIds: string[] = [];
const DAY = 24 * 3600 * 1000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);

const find = (user: TestUser, q: string | null, merchantId = acme.id) =>
  request(app)
    .get('/api/search')
    .query(q === null ? {} : { q })
    .set({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });

const idsOf = (body: Record<string, { id: string }[]>) =>
  Object.values(body).flatMap((group) => group.map((r) => r.id));

beforeAll(async () => {
  acme = await createCompany('search-acme');
  nova = await createCompany('search-nova');
  const mk = async (merchantId: string, role: Role) => {
    const x = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(x.id);
    return x;
  };
  u.admin = await mk(acme.id, 'ADMIN');
  u.viewer = await mk(acme.id, 'VIEWER');
  u.novaAdmin = await mk(nova.id, 'ADMIN');

  await withTenant(acme.id, async (db) => {
    const finance = await db.create(Department, { name: 'Finance' });
    const vendor = await db.create(Vendor, { name: 'Zoomify Inc' });
    const zoomify = await db.create(App, { name: 'Zoomify', vendorId: vendor.id });
    const sub = await db.create(Subscription, { appId: zoomify.id, vendorId: vendor.id, seatsPaid: 64, pricePerSeat: 10_000, yearlyCost: 6_40_000 });
    const gone = await db.create(App, { name: 'Zoomify Legacy', vendorId: vendor.id });
    await db.create(Subscription, { appId: gone.id, vendorId: vendor.id, yearlyCost: 1_000, status: 'CANCELLED' });
    const contract = await db.create(Contract, { vendorId: vendor.id, appId: zoomify.id, startDate: inDays(-300), endDate: inDays(60) });
    const kavya = await db.create(Employee, {
      name: 'Kavya Lakshmi',
      email: 'kavya@acme-search.example',
      departmentId: finance.id,
      aliases: ['k.lakshmi@old-acme.example'],
    });
    await db.create(Employee, { name: 'Sameer Rao', email: 'sameer@acme-search.example' });
    // Ten vendors that all match "bulk": only 8 come back
    for (let i = 1; i <= 10; i += 1) await db.create(Vendor, { name: `Bulkbuy ${i}` });
    Object.assign(acmeIds, { sub: sub.id, vendor: vendor.id, kavya: kavya.id, contract: contract.id });
  });

  // Nova has rows with the same words: none of them may ever show in Acme
  await withTenant(nova.id, async (db) => {
    const vendor = await db.create(Vendor, { name: 'Zoomify Nova' });
    const zoomify = await db.create(App, { name: 'Zoomify', vendorId: vendor.id });
    const sub = await db.create(Subscription, { appId: zoomify.id, vendorId: vendor.id, yearlyCost: 9_00_000 });
    const contract = await db.create(Contract, { vendorId: vendor.id, appId: zoomify.id, startDate: inDays(-100), endDate: inDays(100) });
    const kavya = await db.create(Employee, {
      name: 'Kavya Nova',
      email: 'kavya@nova-search.example',
      aliases: ['k.lakshmi@old-nova.example'],
    });
    novaIds.push(vendor.id, sub.id, contract.id, kavya.id);
  });
});

afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('GET /api/search', () => {
  it('finds apps, vendors and contracts by name, with the yearly cost', async () => {
    const res = await find(u.admin, 'zoomify');
    expect(res.status).toBe(200);
    expect(res.body.apps).toEqual([
      { id: acmeIds.sub, name: 'Zoomify', yearlyCost: 640000, yearlyCostFormatted: '₹6.4 L' },
    ]);
    expect(res.body.vendors).toEqual([{ id: acmeIds.vendor, name: 'Zoomify Inc' }]);
    expect(res.body.contracts).toEqual([{ id: acmeIds.contract, title: 'Zoomify', vendor: 'Zoomify Inc' }]);
    expect(res.body.people).toEqual([]);
  });

  it('finds people by name, by email and by an email alias, with their team', async () => {
    const kavya = { id: acmeIds.kavya, name: 'Kavya Lakshmi', team: 'Finance' };
    for (const q of ['lakshmi', 'kavya@acme', 'k.lakshmi@old-acme']) {
      const res = await find(u.admin, q);
      expect(res.status).toBe(200);
      expect(res.body.people).toEqual([kavya]);
    }
    // A person with no team
    expect((await find(u.admin, 'sameer')).body.people).toEqual([
      expect.objectContaining({ name: 'Sameer Rao', team: null }),
    ]);
  });

  it('returns at most 8 in a group', async () => {
    const res = await find(u.admin, 'bulkbuy');
    expect(res.status).toBe(200);
    expect(res.body.vendors).toHaveLength(8);
  });

  it('% and _ are letters, not wildcards', async () => {
    const res = await find(u.admin, '%%');
    expect(res.status).toBe(200);
    expect(idsOf(res.body)).toEqual([]);
  });

  it('every role in the company may search', async () => {
    const res = await find(u.viewer, 'zoomify');
    expect(res.status).toBe(200);
    expect(res.body.apps).toHaveLength(1);
  });

  it("Nova's rows never appear in Acme, even with the same words", async () => {
    for (const q of ['zoomify', 'nova', 'kavya', 'k.lakshmi']) {
      const res = await find(u.admin, q);
      expect(res.status).toBe(200);
      for (const id of novaIds) expect(idsOf(res.body)).not.toContain(id);
    }
    expect(idsOf((await find(u.admin, 'nova')).body)).toEqual([]);
    // And Nova sees only its own
    const own = await find(u.novaAdmin, 'zoomify', nova.id);
    expect(own.body.apps).toEqual([expect.objectContaining({ yearlyCost: 900000, yearlyCostFormatted: '₹9 L' })]);
    expect(idsOf(own.body)).not.toContain(acmeIds.sub);
  });

  it('someone outside the company gets 403, and no token is 401', async () => {
    expect((await find(u.novaAdmin, 'zoomify', acme.id)).status).toBe(403);
    expect((await request(app).get('/api/search?q=zoomify')).status).toBe(401);
  });

  it('a q of 1 character, no q, over 80 characters or an extra key is a 400', async () => {
    const one = await find(u.admin, 'z');
    expect(one.status).toBe(400);
    expect(one.body.error).toMatchObject({ code: 'VALIDATION_ERROR', fields: { q: 'Type at least 2 characters' } });
    expect((await find(u.admin, ' z ')).status).toBe(400); // trimmed first
    expect((await find(u.admin, null)).status).toBe(400);
    expect((await find(u.admin, 'x'.repeat(81))).status).toBe(400);
    const extra = await request(app)
      .get('/api/search')
      .query({ q: 'zoomify', merchantId: nova.id })
      .set({ Authorization: bearer(u.admin), 'X-Merchant-Id': acme.id });
    expect(extra.status).toBe(400);
  });
});
