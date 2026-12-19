import crypto from 'crypto';
import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, AuditLog } from '../models';
import type { Role } from '../models/Membership';
import { bearer, cleanup, closeDb, createCompany, createUser, createVendor } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const u = {} as Record<'admin' | 'procurement' | 'finance' | 'appOwner' | 'otherOwner' | 'viewer' | 'novaAdmin', User>;
let vendorId: string;
let novaVendorId: string;
let novaAppId: string;
let ownedAppId: string; // owned by appOwner
let othersAppId: string; // owned by otherOwner
const userIds: string[] = [];

const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const mkApp = (merchantId: string, values: Record<string, unknown>) => withTenant(merchantId, (db) => db.create(App, values));
const auditsFor = (entityId: string) => withTenant(acme.id, (db) => db.find(AuditLog, { entityId }));

beforeAll(async () => {
  acme = await createCompany('apps-acme');
  nova = await createCompany('apps-nova');
  const mk = async (merchantId: string, role: Role) => {
    const x = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(x.id);
    return x;
  };
  u.admin = await mk(acme.id, 'ADMIN');
  u.procurement = await mk(acme.id, 'PROCUREMENT');
  u.finance = await mk(acme.id, 'FINANCE');
  u.appOwner = await mk(acme.id, 'APP_OWNER');
  u.otherOwner = await mk(acme.id, 'APP_OWNER');
  u.viewer = await mk(acme.id, 'VIEWER');
  u.novaAdmin = await mk(nova.id, 'ADMIN');

  vendorId = (await createVendor(acme.id, 'Slack')).id;
  novaVendorId = (await createVendor(nova.id, 'Nova Vendor')).id;
  novaAppId = (await mkApp(nova.id, { name: 'Nova Secret App', annualCost: 100 })).id;
  ownedAppId = (await mkApp(acme.id, { name: 'Owned App', vendorId, ownerUserId: u.appOwner.id, annualCost: 386000, seatsPurchased: 100, seatsUsed: 82, category: 'Chat' })).id;
  othersAppId = (await mkApp(acme.id, { name: 'Others App', ownerUserId: u.otherOwner.id, seatsPurchased: 10, seatsUsed: 5, status: 'TRIAL' })).id;
  await mkApp(acme.id, { name: 'Retired App', status: 'RETIRED' });
});
afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('auth + tenant gate', () => {
  it('401 without a token, 400 without X-Merchant-Id, 403 for a non-member', async () => {
    expect((await request(app).get('/api/apps').set('X-Merchant-Id', acme.id)).status).toBe(401);
    expect((await request(app).get('/api/apps').set('Authorization', bearer(u.admin))).status).toBe(400);
    expect((await request(app).get('/api/apps').set(as(u.novaAdmin, acme.id))).status).toBe(403);
  });
});

describe('GET /api/apps', () => {
  it('lists with vendor, owner, money and utilisation', async () => {
    const res = await request(app).get('/api/apps').set(as(u.admin));
    expect(res.status).toBe(200);
    expect(res.body.items.map((a: { name: string }) => a.name).sort()).toEqual(['Others App', 'Owned App', 'Retired App']);
    const owned = res.body.items.find((a: { name: string }) => a.name === 'Owned App');
    expect(owned).toMatchObject({
      status: 'ACTIVE', category: 'Chat', vendor: { id: vendorId, name: 'Slack' }, owner: { id: u.appOwner.id, name: 'Test User' },
      annualCost: 386000, annualCostFormatted: '₹3.9 L', seatsPurchased: 100, seatsUsed: 82, seatsUnused: 18, utilisationPct: 82,
    });
    expect(res.body.nextCursor).toBeNull();
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|totpSecret/);
  });

  it('every role may read', async () => {
    for (const user of Object.values(u).filter((x) => x !== u.novaAdmin)) {
      expect((await request(app).get('/api/apps').set(as(user))).status).toBe(200);
    }
  });

  it("RLS: another company's apps are invisible", async () => {
    const list = await request(app).get('/api/apps').set(as(u.admin));
    expect(list.body.items.map((a: { name: string }) => a.name)).not.toContain('Nova Secret App');
    expect((await request(app).get(`/api/apps/${novaAppId}`).set(as(u.admin))).status).toBe(404);
    const novaList = await request(app).get('/api/apps').set(as(u.novaAdmin, nova.id));
    expect(novaList.body.items.map((a: { name: string }) => a.name)).toEqual(['Nova Secret App']);
  });

  it('filters by status, vendor and name (q), and q is not a wildcard', async () => {
    const byStatus = await request(app).get('/api/apps?status=TRIAL').set(as(u.admin));
    expect(byStatus.body.items.map((a: { name: string }) => a.name)).toEqual(['Others App']);
    const byVendor = await request(app).get(`/api/apps?vendorId=${vendorId}`).set(as(u.admin));
    expect(byVendor.body.items.map((a: { name: string }) => a.name)).toEqual(['Owned App']);
    const byName = await request(app).get('/api/apps?q=owned').set(as(u.admin));
    expect(byName.body.items.map((a: { name: string }) => a.name)).toEqual(['Owned App']);
    const wildcard = await request(app).get('/api/apps?q=%25').set(as(u.admin));
    expect(wildcard.body.items).toEqual([]);
  });

  it('paginates with limit + cursor without gaps or repeats', async () => {
    const p1 = await request(app).get('/api/apps?limit=2').set(as(u.admin));
    expect(p1.body.items).toHaveLength(2);
    expect(p1.body.nextCursor).toEqual(expect.any(String));
    const p2 = await request(app).get(`/api/apps?limit=2&cursor=${p1.body.nextCursor}`).set(as(u.admin));
    expect(p2.body.items).toHaveLength(1);
    expect(p2.body.nextCursor).toBeNull();
    expect(new Set([...p1.body.items, ...p2.body.items].map((a: { id: string }) => a.id)).size).toBe(3);
  });

  it('400 on a bad limit, status, vendorId or cursor', async () => {
    for (const qs of ['limit=1000', 'status=BOGUS', 'vendorId=nope', 'cursor=junk']) {
      expect((await request(app).get(`/api/apps?${qs}`).set(as(u.admin))).status).toBe(400);
    }
  });
});

describe('GET /api/apps/:id', () => {
  it('200 with the app; 404 for a missing one; 400 for a malformed id', async () => {
    const ok = await request(app).get(`/api/apps/${ownedAppId}`).set(as(u.viewer));
    expect(ok.status).toBe(200);
    expect(ok.body.name).toBe('Owned App');
    expect((await request(app).get(`/api/apps/${crypto.randomUUID()}`).set(as(u.admin))).status).toBe(404);
    expect((await request(app).get('/api/apps/nope').set(as(u.admin))).status).toBe(400);
  });
});

describe('POST /api/apps', () => {
  const valid = { name: 'Linear', category: 'Engineering', annualCost: 120000.456, seatsPurchased: 50, seatsUsed: 40, renewalDate: '2027-03-01' };

  it('201 creates (PROCUREMENT), forces the tenant, rounds money, audits', async () => {
    const res = await request(app).post('/api/apps').set(as(u.procurement)).send({ ...valid, vendorId, ownerUserId: u.appOwner.id });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'Linear', status: 'ACTIVE', annualCost: 120000.46, seatsUnused: 10, utilisationPct: 80, renewalDate: '2027-03-01',
      vendor: { id: vendorId }, owner: { id: u.appOwner.id },
    });
    const stored = await withTenant(acme.id, (db) => db.findById(App, res.body.id));
    expect(stored!.merchantId).toBe(acme.id);
    const logs = await auditsFor(res.body.id);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ action: 'app.create', actorId: u.procurement.id, merchantId: acme.id });
  });

  it('403 for FINANCE, VIEWER and APP_OWNER', async () => {
    for (const user of [u.finance, u.viewer, u.appOwner]) {
      const res = await request(app).post('/api/apps').set(as(user)).send({ name: 'Nope' });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it.each([
    ['an empty name', { name: '' }, 'name'],
    ['a negative cost', { annualCost: -1 }, 'annualCost'],
    ['a cost that is not a number', { annualCost: '5' }, 'annualCost'],
    ['fractional seats', { seatsPurchased: 2.5 }, 'seatsPurchased'],
    ['a bad status', { status: 'DEAD' }, 'status'],
    ['a bad date', { renewalDate: '01/03/2027' }, 'renewalDate'],
    ['a malformed vendorId', { vendorId: 'nope' }, 'vendorId'],
  ])('400 for %s', async (_n, over, field) => {
    const res = await request(app).post('/api/apps').set(as(u.admin)).send({ name: 'Valid', ...over });
    expect(res.status).toBe(400);
    expect(res.body.error.fields[field]).toBeDefined();
  });

  it("never trusts a merchantId from the body (rejected, nothing written)", async () => {
    const res = await request(app).post('/api/apps').set(as(u.admin)).send({ name: 'Sneaky', merchantId: nova.id });
    expect(res.status).toBe(400);
    expect(await withTenant(nova.id, (db) => db.count(App, { name: 'Sneaky' }))).toBe(0);
  });

  it("400 for another company's vendor and for an owner who is not a member", async () => {
    const v = await request(app).post('/api/apps').set(as(u.admin)).send({ name: 'X1', vendorId: novaVendorId });
    expect(v.status).toBe(400);
    expect(v.body.error.fields.vendorId).toBe('Vendor not found');
    const o = await request(app).post('/api/apps').set(as(u.admin)).send({ name: 'X2', ownerUserId: u.novaAdmin.id });
    expect(o.status).toBe(400);
    expect(o.body.error.fields.ownerUserId).toBeDefined();
  });

  it('409 for a duplicate name in the same company (but fine in another)', async () => {
    expect((await request(app).post('/api/apps').set(as(u.admin)).send({ name: 'Owned App' })).status).toBe(409);
    expect((await request(app).post('/api/apps').set(as(u.novaAdmin, nova.id)).send({ name: 'Owned App' })).status).toBe(201);
  });

  it('422 SEATS_EXCEEDED when more seats are used than bought', async () => {
    const res = await request(app).post('/api/apps').set(as(u.admin)).send({ name: 'Overfull', seatsPurchased: 5, seatsUsed: 6 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('SEATS_EXCEEDED');
  });
});

describe('PATCH /api/apps/:id', () => {
  it('PROCUREMENT / ADMIN can change anything; audited', async () => {
    const a = await mkApp(acme.id, { name: 'To Patch', annualCost: 1000, seatsPurchased: 10 });
    const res = await request(app).patch(`/api/apps/${a.id}`).set(as(u.procurement)).send({ annualCost: 2500, status: 'TRIAL', vendorId, seatsPurchased: 20 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ annualCost: 2500, status: 'TRIAL', seatsPurchased: 20, vendor: { id: vendorId } });
    expect((await auditsFor(a.id)).map((l) => l.action)).toEqual(['app.update']);
    expect((await request(app).patch(`/api/apps/${a.id}`).set(as(u.admin)).send({ ownerUserId: null })).status).toBe(200);
  });

  it('APP_OWNER can update usage, category and renewal date of THEIR app', async () => {
    const res = await request(app).patch(`/api/apps/${ownedAppId}`).set(as(u.appOwner)).send({ seatsUsed: 90, category: 'Messaging', renewalDate: '2027-01-15' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ seatsUsed: 90, utilisationPct: 90, category: 'Messaging', renewalDate: '2027-01-15' });
  });

  it("APP_OWNER cannot edit someone else's app, nor commercial fields of their own (403)", async () => {
    const other = await request(app).patch(`/api/apps/${othersAppId}`).set(as(u.appOwner)).send({ seatsUsed: 1 });
    expect(other.status).toBe(403);
    const commercial = await request(app).patch(`/api/apps/${ownedAppId}`).set(as(u.appOwner)).send({ annualCost: 1 });
    expect(commercial.status).toBe(403);
    expect(commercial.body.error.message).toContain('annualCost');
    expect((await request(app).get(`/api/apps/${ownedAppId}`).set(as(u.admin))).body.annualCost).toBe(386000);
  });

  it('403 for FINANCE and VIEWER', async () => {
    for (const user of [u.finance, u.viewer]) {
      expect((await request(app).patch(`/api/apps/${ownedAppId}`).set(as(user)).send({ category: 'x' })).status).toBe(403);
    }
  });

  it('400 for an empty body or bad values; 404 across companies; 409 on a taken name; 422 if seats would be exceeded', async () => {
    expect((await request(app).patch(`/api/apps/${ownedAppId}`).set(as(u.admin)).send({})).status).toBe(400);
    expect((await request(app).patch(`/api/apps/${ownedAppId}`).set(as(u.admin)).send({ annualCost: -5 })).status).toBe(400);
    expect((await request(app).patch(`/api/apps/${novaAppId}`).set(as(u.admin)).send({ category: 'x' })).status).toBe(404);
    expect((await request(app).patch(`/api/apps/${ownedAppId}`).set(as(u.admin)).send({ name: 'Others App' })).status).toBe(409);
    const seats = await request(app).patch(`/api/apps/${othersAppId}`).set(as(u.admin)).send({ seatsPurchased: 3 }); // 5 used
    expect(seats.status).toBe(422);
    expect(seats.body.error.code).toBe('SEATS_EXCEEDED');
  });
});

describe('DELETE /api/apps/:id', () => {
  it('204 for a RETIRED app (ADMIN); the app is gone and the delete is audited', async () => {
    const a = await mkApp(acme.id, { name: 'Bye', status: 'RETIRED' });
    expect((await request(app).delete(`/api/apps/${a.id}`).set(as(u.admin))).status).toBe(204);
    expect((await request(app).get(`/api/apps/${a.id}`).set(as(u.admin))).status).toBe(404);
    expect((await auditsFor(a.id)).map((l) => l.action)).toEqual(['app.delete']);
  });

  it('422 APP_NOT_RETIRED for a live app; it survives', async () => {
    const res = await request(app).delete(`/api/apps/${ownedAppId}`).set(as(u.admin));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('APP_NOT_RETIRED');
    expect((await request(app).get(`/api/apps/${ownedAppId}`).set(as(u.admin))).status).toBe(200);
  });

  it('403 for PROCUREMENT, FINANCE, APP_OWNER, VIEWER; 404 across companies; 400 for a bad id', async () => {
    const a = await mkApp(acme.id, { name: 'Protected', status: 'RETIRED' });
    for (const user of [u.procurement, u.finance, u.appOwner, u.viewer]) {
      expect((await request(app).delete(`/api/apps/${a.id}`).set(as(user))).status).toBe(403);
    }
    expect((await request(app).delete(`/api/apps/${novaAppId}`).set(as(u.admin))).status).toBe(404);
    expect((await request(app).delete('/api/apps/nope').set(as(u.admin))).status).toBe(400);
  });
});
