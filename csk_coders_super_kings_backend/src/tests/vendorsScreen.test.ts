import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, AuditLog, Contract, Notification, SpendRecord, Vendor } from '../models';
import type { Role } from '../models/Membership';
import { acmeSpec, seedCompany } from '../seeds/company';
import { clearBriefCache } from '../services/vendorBrief.service';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

// The Vendors screen: list + KPIs, detail, brief, edit, merge. Acme is seeded exactly as in the demo.

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const users: Partial<Record<Role | 'novaAdmin' | 'admin2', User>> = {};
const userIds: string[] = [];
let novaVendorId: string;

const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const u = (k: keyof typeof users) => users[k]!;

interface ListItem {
  id: string;
  name: string;
  appsCount: number;
  yearlySpend: { value: number; formatted: string };
  changeVsLastYear: number | null;
  nextRenewal: string | null;
}

async function vendorId(name: string) {
  const v = await withTenant(acme.id, (db) => db.findOne(Vendor, { name }));
  return v!.id;
}

beforeAll(async () => {
  acme = await createCompany('acme-vendors');
  nova = await createCompany('nova-vendors');
  for (const role of ['OWNER', 'ADMIN', 'PROCUREMENT', 'FINANCE', 'APP_OWNER', 'VIEWER'] as Role[]) {
    users[role] = await createUser({ memberships: [{ merchantId: acme.id, role }] });
    userIds.push(users[role]!.id);
  }
  users.admin2 = await createUser({ memberships: [{ merchantId: acme.id, role: 'ADMIN' }] });
  users.novaAdmin = await createUser({ memberships: [{ merchantId: nova.id, role: 'ADMIN' }] });
  userIds.push(users.admin2.id, users.novaAdmin.id);

  await withTenant(acme.id, (db) => seedCompany(db, acmeSpec()));
  await withTenant(nova.id, (db) =>
    seedCompany(db, { slug: 'nova', people: 40, apps: 6, vendors: 3, seats: 60, usedPct: 0.8, spend: 900_000, savings: [] }),
  );
  novaVendorId = (await withTenant(nova.id, (db) => db.findOne(Vendor)))!.id;
}, 120_000);

beforeEach(() => clearBriefCache());

afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('GET /api/vendors (list + KPI strip)', () => {
  it('seed: 41 vendors, sorted by yearly spend, with the board numbers', async () => {
    const res = await request(app).get('/api/vendors?limit=100').set(as(u('VIEWER')));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(41);
    expect(res.body.items).toHaveLength(41);
    expect(res.body.nextCursor).toBeNull();

    const items = res.body.items as ListItem[];
    expect(items.slice(0, 6).map((v) => `${v.name} ${v.yearlySpend.formatted}`)).toEqual([
      'Microsoft ₹69.3 L', 'Salesforce ₹42 L', 'Atlassian ₹22.1 L', 'Adobe ₹13.4 L', 'Figma ₹9.2 L', 'Zoom ₹6.4 L',
    ]);
    const values = items.map((v) => v.yearlySpend.value);
    expect(values).toEqual([...values].sort((a, b) => b - a));

    const ms = items[0];
    expect(ms.appsCount).toBe(2);
    expect(ms.changeVsLastYear).toBeCloseTo(0.06, 2);
    const zoom = items.find((v) => v.name === 'Zoom')!;
    expect(zoom.changeVsLastYear).toBeCloseTo(-0.12, 2);

    expect(res.body.summary).toMatchObject({
      vendors: 41,
      subscriptions: 86,
      yearlySpend: { value: 28_400_000, formatted: '₹2.84 Cr' },
      renewingSoon: { days: 60, vendors: 5, atStake: { formatted: '₹62.9 L' } },
    });
    expect(res.body.summary.top5Share).toBeCloseTo(0.549, 3);
  });

  it("each vendor's yearly spend equals the sum of its subscriptions", async () => {
    const res = await request(app).get('/api/vendors?limit=100').set(as(u('FINANCE')));
    const apps = await withTenant(acme.id, (db) => db.find(App));
    for (const v of res.body.items as ListItem[]) {
      const sum = apps.filter((a) => a.vendorId === v.id && a.status !== 'RETIRED').reduce((s, a) => s + a.annualCost, 0);
      expect(v.yearlySpend.value).toBeCloseTo(sum, 2);
    }
    const total = (res.body.items as ListItem[]).reduce((s, v) => s + v.yearlySpend.value, 0);
    expect(total).toBeCloseTo(res.body.summary.yearlySpend.value, 2);
  });

  it('search matches vendor and app names; the KPI strip stays whole-company', async () => {
    const res = await request(app).get('/api/vendors?search=jira').set(as(u('VIEWER')));
    expect(res.body.items.map((v: ListItem) => v.name)).toEqual(['Atlassian']);
    expect(res.body.total).toBe(1);
    expect(res.body.summary.vendors).toBe(41);
  });

  it('pages with limit + cursor and no repeats', async () => {
    const p1 = await request(app).get('/api/vendors?limit=25').set(as(u('VIEWER')));
    const p2 = await request(app).get(`/api/vendors?limit=25&cursor=${p1.body.nextCursor}`).set(as(u('VIEWER')));
    expect(p2.body.nextCursor).toBeNull();
    const ids = [...p1.body.items, ...p2.body.items].map((v: ListItem) => v.id);
    expect(new Set(ids).size).toBe(41);
  });

  it('400 on a bad sort, an over-long search or a bad cursor', async () => {
    expect((await request(app).get('/api/vendors?sort=price').set(as(u('VIEWER')))).status).toBe(400);
    expect((await request(app).get(`/api/vendors?search=${'x'.repeat(101)}`).set(as(u('VIEWER')))).status).toBe(400);
    expect((await request(app).get('/api/vendors?cursor=nonsense').set(as(u('VIEWER')))).status).toBe(400);
  });

  it("RLS: another company's vendors never appear", async () => {
    const res = await request(app).get('/api/vendors?limit=100').set(as(u('ADMIN')));
    expect(res.body.items.map((v: ListItem) => v.id)).not.toContain(novaVendorId);
    const nv = await request(app).get('/api/vendors').set(as(u('novaAdmin'), nova.id));
    expect(nv.body.summary.vendors).toBe(3);
  });

  it('403 without a membership in the company', async () => {
    expect((await request(app).get('/api/vendors').set(as(u('novaAdmin')))).status).toBe(403);
  });
});

describe('GET /api/vendors/:id (detail)', () => {
  it('Microsoft: KPIs, apps, contract, contact, 4 years of spend, quarters and savings ideas', async () => {
    const id = await vendorId('Microsoft');
    const res = await request(app).get(`/api/vendors/${id}`).set(as(u('APP_OWNER')));
    expect(res.status).toBe(200);
    expect(res.body.kpis).toMatchObject({
      yearlySpend: { formatted: '₹69.3 L' },
      appsCount: 2,
      contractsCount: 1,
    });
    expect(res.body.kpis.shareOfSpend).toBeCloseTo(0.244, 3);
    expect(res.body.apps[0]).toMatchObject({ name: 'Microsoft 365 E3', seatsPurchased: 1650, seatsUsed: 1624 });
    expect(res.body.contracts.map((c: { reference: string }) => c.reference)).toEqual(['Enterprise agreement EA-2291']);
    expect(res.body.accountManager).toEqual({ name: 'Ritu Sharma', email: 'ritu.s@partner.example', phone: null });
    expect(res.body.spendByYear.map((y: { amount: { formatted: string } }) => y.amount.formatted)).toEqual([
      '₹55.1 L', '₹61 L', '₹65.4 L', '₹69.3 L',
    ]);
    expect(res.body.spendByQuarter).toHaveLength(4);
    expect(res.body.openRecommendations.map((r: { title: string }) => r.title)).toContain('Reclaim unused Microsoft 365 E3 seats');
  });

  it("RLS: another company's vendor is 404", async () => {
    expect((await request(app).get(`/api/vendors/${novaVendorId}`).set(as(u('ADMIN')))).status).toBe(404);
  });

  it('400 on a malformed id', async () => {
    expect((await request(app).get('/api/vendors/123').set(as(u('ADMIN')))).status).toBe(400);
  });
});

describe('GET /api/vendors/:id/brief', () => {
  it('without AI keys, the template writes it from the facts', async () => {
    const res = await request(app).get(`/api/vendors/${await vendorId('Microsoft')}/brief`).set(as(u('VIEWER')));
    expect(res.status).toBe(200);
    expect(res.body.source).toBe('rules');
    expect(res.body.text).toMatch(/^26 of 1,650 Microsoft 365 E3 seats are not assigned to anyone\. Ask for a true-down before the \d+ \w+ \d{4} renewal\.$/);
  });

  it('refresh: OWNER/ADMIN only (403 for FINANCE); 404 across companies', async () => {
    const id = await vendorId('Zoom');
    expect((await request(app).post(`/api/vendors/${id}/brief/refresh`).set(as(u('FINANCE')))).status).toBe(403);
    expect((await request(app).post(`/api/vendors/${id}/brief/refresh`).set(as(u('ADMIN')))).status).toBe(200);
    expect((await request(app).get(`/api/vendors/${novaVendorId}/brief`).set(as(u('ADMIN')))).status).toBe(404);
  });
});

describe('PATCH /api/vendors/:id (account manager, notes)', () => {
  it('PROCUREMENT updates the contact; audit keeps field names only', async () => {
    const id = await vendorId('Figma');
    const body = { accountManager: { name: 'New Person', email: 'new.p@partner.example', phone: '+91 22 5555 0100' }, notes: 'Prefers email.' };
    const res = await request(app).patch(`/api/vendors/${id}`).set(as(u('PROCUREMENT'))).send(body);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject(body);

    const log = await withTenant(acme.id, (db) =>
      db.findOne(AuditLog, { entityId: id, action: 'vendor.update' }).sort({ createdAt: -1 }),
    );
    expect(JSON.stringify(log!.meta)).not.toContain('new.p@partner.example');
  });

  it('403 for FINANCE, APP_OWNER and VIEWER', async () => {
    const id = await vendorId('Figma');
    for (const role of ['FINANCE', 'APP_OWNER', 'VIEWER'] as const) {
      expect((await request(app).patch(`/api/vendors/${id}`).set(as(u(role))).send({ notes: 'x' })).status).toBe(403);
    }
  });

  it('400 with field errors; 404 across companies', async () => {
    const id = await vendorId('Figma');
    const bad = await request(app).patch(`/api/vendors/${id}`).set(as(u('ADMIN'))).send({ accountManager: { name: '', email: 'nope' } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    expect((await request(app).patch(`/api/vendors/${novaVendorId}`).set(as(u('ADMIN'))).send({ notes: 'x' })).status).toBe(404);
  });
});

describe('POST /api/vendors/:id/merge', () => {
  async function duplicateOf(targetName: string) {
    const target = await vendorId(targetName);
    return withTenant(acme.id, async (db) => {
      const dup = await db.create(Vendor, { name: `${targetName} Ltd (dup ${Date.now()})`, notes: 'From the old import' });
      const a = await db.create(App, { vendorId: dup.id, name: `${targetName} extra ${Date.now()}`, annualCost: 120_000 });
      await db.create(Contract, { vendorId: dup.id, appId: a.id, startDate: '2026-01-01', endDate: '2027-01-01', reference: 'Old order' });
      await db.create(SpendRecord, { appId: a.id, vendorId: dup.id, amount: 10_000, periodStart: '2026-10-01' });
      return { source: dup.id, target };
    });
  }

  const counts = (vendorIdValue: string) =>
    withTenant(acme.id, async (db) => ({
      apps: await db.count(App, { vendorId: vendorIdValue }),
      contracts: await db.count(Contract, { vendorId: vendorIdValue }),
      spend: await db.count(SpendRecord, { vendorId: vendorIdValue }),
    }));

  it('moves every app, contract and invoice; keeps all links; hides the duplicate; audits and notifies', async () => {
    const { source, target } = await duplicateOf('Zoom');
    const before = { s: await counts(source), t: await counts(target) };

    const res = await request(app).post(`/api/vendors/${source}/merge`).set(as(u('ADMIN'))).send({ intoVendorId: target });
    expect(res.status).toBe(200);
    expect(res.body.moved).toEqual({ apps: 1, contracts: 1, spendRecords: 1 });
    expect(res.body.vendor.notes).toContain('From the old import');

    const after = { s: await counts(source), t: await counts(target) };
    expect(after.s).toEqual({ apps: 0, contracts: 0, spend: 0 });
    expect(after.t).toEqual({
      apps: before.t.apps + before.s.apps,
      contracts: before.t.contracts + before.s.contracts,
      spend: before.t.spend + before.s.spend,
    });

    expect((await request(app).get(`/api/vendors/${source}`).set(as(u('ADMIN')))).status).toBe(404);
    const list = await request(app).get('/api/vendors?limit=100').set(as(u('ADMIN')));
    expect(list.body.summary.vendors).toBe(41);

    const log = await withTenant(acme.id, (db) => db.findOne(AuditLog, { entityId: source, action: 'vendor.merge' }));
    expect(log).not.toBeNull();
    const note = await withTenant(acme.id, (db) =>
      db.findOne(Notification, { userId: u('admin2').id, type: 'vendor.merged' }),
    );
    expect(note?.link).toBe(`/vendors?vendor=${target}`);
  });

  it('403 for PROCUREMENT and FINANCE (only owners and admins merge)', async () => {
    const { source, target } = await duplicateOf('Miro');
    for (const role of ['PROCUREMENT', 'FINANCE'] as const) {
      expect((await request(app).post(`/api/vendors/${source}/merge`).set(as(u(role))).send({ intoVendorId: target })).status).toBe(403);
    }
    expect((await counts(source)).apps).toBe(1);
  });

  it('422 into itself; 404 into another company; 400 without a target', async () => {
    const { source } = await duplicateOf('DocuSign');
    const self = await request(app).post(`/api/vendors/${source}/merge`).set(as(u('OWNER'))).send({ intoVendorId: source });
    expect(self.status).toBe(422);
    expect(self.body.error.code).toBe('SAME_VENDOR');
    expect((await request(app).post(`/api/vendors/${source}/merge`).set(as(u('OWNER'))).send({ intoVendorId: novaVendorId })).status).toBe(404);
    expect((await request(app).post(`/api/vendors/${source}/merge`).set(as(u('OWNER'))).send({})).status).toBe(400);
    expect((await counts(source)).apps).toBe(1); // nothing moved
  });
});
