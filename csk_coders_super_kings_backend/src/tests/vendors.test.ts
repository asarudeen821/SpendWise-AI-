import request from 'supertest';
import app from '../app';
import { App, AuditLog, Vendor } from '../models';
import type { Role } from '../models/Membership';
import { withTenant } from '../lib/tenant';
import { bearer, cleanup, closeDb, createCompany, createUser, createVendor } from './helpers';

let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
let admin: Awaited<ReturnType<typeof createUser>>;
let viewer: Awaited<ReturnType<typeof createUser>>;
let novaAdmin: Awaited<ReturnType<typeof createUser>>;
let novaVendorId: string;
const userIds: string[] = [];

const as = (user: Awaited<ReturnType<typeof createUser>>, merchantId: string) => ({
  Authorization: bearer(user),
  'X-Merchant-Id': merchantId,
});

beforeAll(async () => {
  acme = await createCompany('acme');
  nova = await createCompany('nova');
  const mk = async (merchantId: string, role: Role) => {
    const u = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(u.id);
    return u;
  };
  admin = await mk(acme.id, 'ADMIN');
  viewer = await mk(acme.id, 'VIEWER');
  novaAdmin = await mk(nova.id, 'ADMIN');
  novaVendorId = (await createVendor(nova.id, 'Nova Secret Vendor')).id;
  await createVendor(acme.id, 'Acme Vendor 1');
  await createVendor(acme.id, 'Acme Vendor 2');
  await createVendor(acme.id, 'Acme Vendor 3');
});

afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('auth + tenant gate', () => {
  it('401 without a token', async () => {
    const res = await request(app).get('/api/vendors').set('X-Merchant-Id', acme.id);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('400 without X-Merchant-Id', async () => {
    const res = await request(app).get('/api/vendors').set('Authorization', bearer(admin));
    expect(res.status).toBe(400);
    expect(res.body.error.fields['X-Merchant-Id']).toBeDefined();
  });

  it('403 when the user has no membership in that company', async () => {
    const res = await request(app).get('/api/vendors').set(as(novaAdmin, acme.id));
    expect(res.status).toBe(403);
  });

  it('403 COMPANY_PAUSED for a paused company', async () => {
    const paused = await createCompany('paused', true);
    const u = await createUser({ memberships: [{ merchantId: paused.id, role: 'ADMIN' }] });
    const res = await request(app).get('/api/vendors').set(as(u, paused.id));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('COMPANY_PAUSED');
    await cleanup([paused.id], [u.id]);
  });
});

describe('GET /api/vendors', () => {
  it('lists the company vendors with money fields and a null cursor at the end', async () => {
    const res = await request(app).get('/api/vendors').set(as(admin, acme.id));
    expect(res.status).toBe(200);
    expect(res.body.items.map((v: { name: string }) => v.name).sort()).toEqual(['Acme Vendor 1', 'Acme Vendor 2', 'Acme Vendor 3']);
    expect(res.body.items[0]).toMatchObject({ annualSpend: 0, annualSpendFormatted: '₹0' });
    expect(res.body.nextCursor).toBeNull();
  });

  it('any role may read (VIEWER)', async () => {
    const res = await request(app).get('/api/vendors').set(as(viewer, acme.id));
    expect(res.status).toBe(200);
  });

  it("RLS: another company's vendors are invisible", async () => {
    const res = await request(app).get('/api/vendors').set(as(admin, acme.id));
    expect(res.body.items.map((v: { name: string }) => v.name)).not.toContain('Nova Secret Vendor');
    const byId = await request(app).get(`/api/vendors/${novaVendorId}`).set(as(admin, acme.id));
    expect(byId.status).toBe(404);
  });

  it('paginates with limit + cursor without gaps or repeats', async () => {
    const p1 = await request(app).get('/api/vendors?limit=2').set(as(admin, acme.id));
    expect(p1.body.items).toHaveLength(2);
    expect(p1.body.nextCursor).toEqual(expect.any(String));
    const p2 = await request(app).get(`/api/vendors?limit=2&cursor=${p1.body.nextCursor}`).set(as(admin, acme.id));
    expect(p2.body.items).toHaveLength(1);
    expect(p2.body.nextCursor).toBeNull();
    const ids = [...p1.body.items, ...p2.body.items].map((v: { id: string }) => v.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('400 on invalid limit / cursor', async () => {
    const big = await request(app).get('/api/vendors?limit=1000').set(as(admin, acme.id));
    expect(big.status).toBe(400);
    expect(big.body.error.fields.limit).toBeDefined();
    const bad = await request(app).get('/api/vendors?cursor=nonsense').set(as(admin, acme.id));
    expect(bad.status).toBe(400);
  });
});

describe('POST /api/vendors', () => {
  it('201 creates, forces the tenant, writes an audit row', async () => {
    const res = await request(app).post('/api/vendors').set(as(admin, acme.id)).send({ name: '  Figma ', category: 'Design' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Figma', category: 'Design' });

    const stored = await withTenant(acme.id, (db) => db.findById(Vendor, res.body.id));
    expect(stored?.merchantId).toBe(acme.id);

    const logs = await withTenant(acme.id, (db) => db.find(AuditLog, { entityId: res.body.id }));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ action: 'vendor.create', actorId: admin.id, merchantId: acme.id });
  });

  it('403 for a role that may not create (VIEWER)', async () => {
    const res = await request(app).post('/api/vendors').set(as(viewer, acme.id)).send({ name: 'Nope' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('400 with field errors on bad input', async () => {
    const res = await request(app).post('/api/vendors').set(as(admin, acme.id)).send({ name: '', contactEmail: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(['name', 'contactEmail']));
  });

  it('never trusts a merchantId from the body (rejected, nothing written)', async () => {
    const res = await request(app).post('/api/vendors').set(as(admin, acme.id)).send({ name: 'Sneaky', merchantId: nova.id });
    expect(res.status).toBe(400);
    const leaked = await withTenant(nova.id, (db) => db.count(Vendor, { name: 'Sneaky' }));
    expect(leaked).toBe(0);
  });

  it('409 on a duplicate name in the same company, but the same name is fine in another', async () => {
    const dup = await request(app).post('/api/vendors').set(as(admin, acme.id)).send({ name: 'Acme Vendor 1' });
    expect(dup.status).toBe(409);
    const other = await request(app).post('/api/vendors').set(as(novaAdmin, nova.id)).send({ name: 'Acme Vendor 1' });
    expect(other.status).toBe(201);
  });

  it('400 on malformed JSON', async () => {
    const res = await request(app).post('/api/vendors').set(as(admin, acme.id)).set('Content-Type', 'application/json').send('{bad');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('PATCH / DELETE /api/vendors/:id', () => {
  it('PATCH updates, audits; 403 for VIEWER; 400 for empty body; 404 across companies', async () => {
    const v = await createVendor(acme.id, 'To Patch');
    const ok = await request(app).patch(`/api/vendors/${v.id}`).set(as(admin, acme.id)).send({ category: 'Security' });
    expect(ok.status).toBe(200);
    expect(ok.body.category).toBe('Security');

    expect((await request(app).patch(`/api/vendors/${v.id}`).set(as(viewer, acme.id)).send({ category: 'x' })).status).toBe(403);
    expect((await request(app).patch(`/api/vendors/${v.id}`).set(as(admin, acme.id)).send({})).status).toBe(400);
    expect((await request(app).patch(`/api/vendors/${novaVendorId}`).set(as(admin, acme.id)).send({ category: 'x' })).status).toBe(404);
  });

  it('DELETE: 204 happy path, 403 for PROCUREMENT-less VIEWER, 404 across companies', async () => {
    const v = await createVendor(acme.id, 'To Delete');
    expect((await request(app).delete(`/api/vendors/${v.id}`).set(as(viewer, acme.id))).status).toBe(403);
    expect((await request(app).delete(`/api/vendors/${novaVendorId}`).set(as(admin, acme.id))).status).toBe(404);
    expect((await request(app).delete(`/api/vendors/${v.id}`).set(as(admin, acme.id))).status).toBe(204);
    expect((await request(app).get(`/api/vendors/${v.id}`).set(as(admin, acme.id))).status).toBe(404);
  });

  it('422 when the vendor still has apps (business rule); the vendor survives', async () => {
    const v = await createVendor(acme.id, 'Has Apps');
    await withTenant(acme.id, (db) => db.create(App, { vendorId: v.id, name: 'Some App' }));
    const res = await request(app).delete(`/api/vendors/${v.id}`).set(as(admin, acme.id));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VENDOR_HAS_APPS');
    expect((await request(app).get(`/api/vendors/${v.id}`).set(as(admin, acme.id))).status).toBe(200);
  });

  it('400 on a malformed id', async () => {
    expect((await request(app).get('/api/vendors/not-a-uuid').set(as(admin, acme.id))).status).toBe(400);
  });
});

describe('tenant isolation (TenantDb)', () => {
  it('a tenant query for an empty company sees no rows at all', async () => {
    const count = await withTenant('00000000-0000-4000-8000-000000000000', (db) => db.count(Vendor));
    expect(count).toBe(0);
  });

  it('a tenant context forces merchantId and cannot insert a row for another company', async () => {
    const row = await withTenant(acme.id, (db) => db.create(Vendor, { merchantId: nova.id, name: 'Cross Insert' }));
    expect(row.merchantId).toBe(acme.id);
    expect(await withTenant(nova.id, (db) => db.count(Vendor, { _id: row.id }))).toBe(0);
    await withTenant(acme.id, (db) => db.deleteOne(Vendor, { _id: row.id }));
  });

  it('a failed request (4xx) writes nothing', async () => {
    const res = await request(app).post('/api/vendors').set(as(admin, acme.id)).send({ name: 'Acme Vendor 1' });
    expect(res.status).toBe(409);
    const rows = await withTenant(acme.id, (db) => db.count(Vendor, { name: 'Acme Vendor 1' }));
    expect(rows).toBe(1);
  });
});
