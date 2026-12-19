import request from 'supertest';
import app from '../app';
import { logger } from '../lib/logger';
import { withTenant } from '../lib/tenant';
import { AuditLog, Integration, Merchant, Notification, PlatformImpersonation, SpendRecord } from '../models';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type Company = Awaited<ReturnType<typeof createCompany>>;
type TUser = Awaited<ReturnType<typeof createUser>>;

let company: Company; // the one staff pause / resume / view
let other: Company; // another company the read-only token must not reach
let trial: Company; // new, FREE -> TRIAL
let paused: Company;
let platform: TUser;
let owner: TUser;
let owner2: TUser;
let finance: TUser;
let otherOwner: TUser;

const REASON = 'Card payments failed three times';
const staff = () => ({ Authorization: bearer(platform) });
const list = (qs = '') => request(app).get(`/api/platform/merchants?limit=100${qs}`).set(staff());
/** Platform-level audit rows have merchantId: null. */
const platformAuditCount = (action: string, entityId: string) =>
  AuditLog.countDocuments({ merchantId: null, action, entityId });
const companyAudit = (merchantId: string, action: string) =>
  withTenant(merchantId, (db) => db.find(AuditLog, { action }));

beforeAll(async () => {
  const tag = `pl${Date.now().toString(36)}`;
  company = await createCompany(`${tag}-acme`);
  other = await createCompany(`${tag}-other`);
  trial = await createCompany(`${tag}-trial`);
  paused = await createCompany(`${tag}-paused`, true);
  // Older than 30 days on a paid plan -> ACTIVE; the trial company stays FREE and new.
  await Merchant.collection.updateMany(
    { _id: { $in: [company.id, other.id] } } as never,
    { $set: { plan: 'GROWTH', createdAt: new Date(Date.now() - 90 * 86_400_000) } },
  );
  await withTenant(company.id, async (db) => {
    const month = new Date();
    const periodStart = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}-01`;
    await db.create(SpendRecord, { amount: 2_500_000, periodStart });
  });

  platform = await createUser({ platform: true }); // no membership anywhere
  owner = await createUser({ memberships: [{ merchantId: company.id, role: 'OWNER' }] });
  owner2 = await createUser({ memberships: [{ merchantId: company.id, role: 'OWNER' }] });
  finance = await createUser({ memberships: [{ merchantId: company.id, role: 'FINANCE' }] });
  otherOwner = await createUser({ memberships: [{ merchantId: other.id, role: 'OWNER' }] });
});

afterAll(async () => {
  await AuditLog.deleteMany({ actorId: platform.id }).catch(() => undefined);
  await cleanup(
    [company.id, other.id, trial.id, paused.id],
    [platform.id, owner.id, owner2.id, finance.id, otherOwner.id],
  );
  await closeDb();
});

describe('access', () => {
  it('404 for anyone who is not staff, on every platform route; 401 without a token', async () => {
    const asOwner = { Authorization: bearer(owner) };
    expect((await request(app).get('/api/platform/merchants').set(asOwner)).status).toBe(404);
    expect((await request(app).post(`/api/platform/merchants/${company.id}/pause`).set(asOwner).send({ reason: REASON })).status).toBe(404);
    expect((await request(app).post(`/api/platform/impersonate/${company.id}`).set(asOwner)).status).toBe(404);
    const res = await request(app).get('/api/platform/merchants').set(asOwner);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect((await request(app).get('/api/platform/merchants')).status).toBe(401);
  });

  it('GET /api/me tells the app who is staff', async () => {
    expect((await request(app).get('/api/me').set(staff())).body).toMatchObject({ id: platform.id, isPlatformAdmin: true });
    expect((await request(app).get('/api/me').set({ Authorization: bearer(owner) })).body.isPlatformAdmin).toBe(false);
  });

  it('staff have no tenant access with their normal token', async () => {
    const res = await request(app).get('/api/vendors').set({ ...staff(), 'X-Merchant-Id': company.id });
    expect(res.status).toBe(403);
  });
});

describe('GET /api/platform/merchants', () => {
  it('lists every company with the board columns, without a membership', async () => {
    const res = await list();
    expect(res.status).toBe(200);
    const row = res.body.items.find((m: { id: string }) => m.id === company.id);
    expect(row).toMatchObject({
      name: company.name,
      slug: company.slug,
      logoUrl: null,
      plan: 'GROWTH',
      users: 3,
      apps: 0,
      spendTracked: 2_500_000,
      spendTrackedFormatted: '₹25 L',
      status: 'ACTIVE',
    });
    expect(Object.keys(row).sort()).toEqual(
      ['apps', 'id', 'lastActiveAt', 'logoUrl', 'name', 'plan', 'slug', 'spendTracked', 'spendTrackedFormatted', 'status', 'users'],
    );
    const statuses = Object.fromEntries(res.body.items.map((m: { id: string; status: string }) => [m.id, m.status]));
    expect(statuses[trial.id]).toBe('TRIAL');
    expect(statuses[paused.id]).toBe('PAUSED');
  });

  it('searches by name or slug and filters by status', async () => {
    const byName = await list(`&search=${encodeURIComponent(company.name)}`);
    expect(byName.body.items.map((m: { id: string }) => m.id)).toEqual([company.id]);
    const bySlug = await list(`&search=${company.slug.toUpperCase()}`);
    expect(bySlug.body.items.map((m: { id: string }) => m.id)).toEqual([company.id]);
    expect((await list('&search=%25%25nothing%25%25')).body.items).toEqual([]);

    const pausedOnly = await list('&status=PAUSED');
    expect(pausedOnly.body.items.every((m: { status: string }) => m.status === 'PAUSED')).toBe(true);
    expect(pausedOnly.body.items.map((m: { id: string }) => m.id)).toContain(paused.id);
    const trials = await list('&status=TRIAL');
    expect(trials.body.items.map((m: { id: string }) => m.id)).toContain(trial.id);
    expect(trials.body.items.map((m: { id: string }) => m.id)).not.toContain(company.id);
  });

  it('chip counts follow the search but not the status; KPIs cover all of SpendWise', async () => {
    const tag = company.slug.split('-')[1]; // shared by the four test companies
    const res = await list(`&search=${tag}&status=PAUSED`);
    expect(res.body.counts).toEqual({ all: 4, active: 2, trial: 1, paused: 1 });

    const all = await list();
    expect(all.body.kpis.companies).toBe(all.body.counts.all);
    expect(all.body.kpis.spendTracked).toBeGreaterThanOrEqual(2_500_000);

    const before = all.body.kpis.openIssues;
    await withTenant(company.id, (db) => db.create(Integration, { key: 'zoom', status: 'NEEDS_ATTENTION' }));
    expect((await list()).body.kpis.openIssues).toBe(before + 1);
  });

  it('counts a company as active this week from its own audit log, not staff actions', async () => {
    const before = (await list()).body;
    const row = before.items.find((m: { id: string }) => m.id === other.id);
    expect(row.lastActiveAt).toBeNull();
    await request(app).get('/api/vendors').set({ Authorization: bearer(otherOwner), 'X-Merchant-Id': other.id });
    await withTenant(other.id, (db) =>
      db.create(AuditLog, { actorId: otherOwner.id, action: 'vendor.create', entityType: 'Vendor', summary: 'x' }),
    );
    const after = (await list()).body;
    expect(after.items.find((m: { id: string }) => m.id === other.id).lastActiveAt).not.toBeNull();
    expect(after.kpis.activeThisWeek).toBe(before.kpis.activeThisWeek + 1);
  });

  it('pages with the cursor without repeats', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res: request.Response = await request(app)
        .get(`/api/platform/merchants?limit=2${cursor ? `&cursor=${cursor}` : ''}`)
        .set(staff());
      expect(res.status).toBe(200);
      seen.push(...res.body.items.map((m: { id: string }) => m.id));
      cursor = res.body.nextCursor;
    } while (cursor);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toEqual(expect.arrayContaining([company.id, other.id, trial.id, paused.id]));
  });

  it('400 on a bad limit, status, cursor or unknown parameter', async () => {
    expect((await request(app).get('/api/platform/merchants?limit=0').set(staff())).status).toBe(400);
    expect((await list('&status=GONE')).status).toBe(400);
    expect((await list('&cursor=nope')).status).toBe(400);
    expect((await list('&merchantId=x')).status).toBe(400);
  });
});

describe('pause and resume', () => {
  const pause = (id: string, body: object) => request(app).post(`/api/platform/merchants/${id}/pause`).set(staff()).send(body);
  const resume = (id: string, body: object) => request(app).post(`/api/platform/merchants/${id}/resume`).set(staff()).send(body);

  it('needs a reason of 10 to 500 characters', async () => {
    expect((await pause(company.id, {})).status).toBe(400);
    const short = await pause(company.id, { reason: 'too short' });
    expect(short.status).toBe(400);
    expect(short.body.error.fields.reason).toMatch(/10/);
    expect((await pause(company.id, { reason: 'x'.repeat(501) })).status).toBe(400);
    expect((await pause(company.id, { reason: REASON, merchantId: other.id })).status).toBe(400);
  });

  it('pauses: owners are told why, both audit logs get a row, members are blocked; 409 the second time', async () => {
    const headers = { Authorization: bearer(finance), 'X-Merchant-Id': company.id };
    expect((await request(app).get('/api/vendors').set(headers)).status).toBe(200);

    const res = await pause(company.id, { reason: REASON });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: company.id, status: 'PAUSED' });

    const notes = await withTenant(company.id, (db) =>
      db.find(Notification, { title: 'SpendWise paused your company' }),
    );
    expect(notes.map((n) => n.userId).sort()).toEqual([owner.id, owner2.id].sort()); // owners only
    expect(notes[0].body).toBe(REASON);

    const own = await companyAudit(company.id, 'platform.merchant.pause');
    expect(own).toHaveLength(1);
    expect(own[0].summary).toBe('SpendWise paused your company');
    expect(JSON.stringify(own[0].meta)).not.toContain(REASON);
    expect(await platformAuditCount('merchant.pause', company.id)).toBe(1);

    const blocked = await request(app).get('/api/vendors').set(headers);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('COMPANY_PAUSED');

    const again = await pause(company.id, { reason: REASON });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_PAUSED');
  });

  it('resumes and restores access; 409 when not paused', async () => {
    const res = await resume(company.id, { reason: 'Payment received, all clear' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ACTIVE');
    expect((await request(app).get('/api/vendors').set({ Authorization: bearer(finance), 'X-Merchant-Id': company.id })).status).toBe(200);
    expect(await companyAudit(company.id, 'platform.merchant.resume')).toHaveLength(1);

    const again = await resume(company.id, { reason: 'Payment received, all clear' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('NOT_PAUSED');
  });

  it('PATCH /paused still works as an alias (with a reason)', async () => {
    const url = `/api/platform/merchants/${trial.id}/paused`;
    expect((await request(app).patch(url).set(staff()).send({ paused: true })).status).toBe(400);
    const res = await request(app).patch(url).set(staff()).send({ paused: true, reason: REASON });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('PAUSED');
    await request(app).patch(url).set(staff()).send({ paused: false, reason: REASON });
  });

  it('404 for an unknown company; 400 for a bad id', async () => {
    expect((await pause('00000000-0000-4000-8000-000000000000', { reason: REASON })).status).toBe(404);
    expect((await pause('not-a-uuid', { reason: REASON })).status).toBe(400);
  });
});

describe('POST /api/platform/impersonate/:id (read-only view)', () => {
  let token: string;
  const asStaffView = (merchantId: string) => ({ Authorization: `Bearer ${token}`, 'X-Merchant-Id': merchantId });

  beforeAll(async () => {
    const res = await request(app).post(`/api/platform/impersonate/${company.id}`).set(staff());
    expect(res.status).toBe(200);
    expect(await platformAuditCount('platform.impersonate', company.id)).toBe(1);
    expect(res.body.slug).toBe(company.slug);
    const minutes = (new Date(res.body.expiresAt).getTime() - Date.now()) / 60000;
    expect(minutes).toBeGreaterThan(29);
    expect(minutes).toBeLessThanOrEqual(30);
    token = res.body.token;
  });

  it('can GET the company dashboard without a membership', async () => {
    const res = await request(app).get('/api/dashboard/summary').set(asStaffView(company.id));
    expect(res.status).toBe(200);
  });

  it('logs "SpendWise staff viewed your company" once per token', async () => {
    await request(app).get('/api/vendors').set(asStaffView(company.id));
    await request(app).get('/api/vendors').set(asStaffView(company.id));
    const rows = await companyAudit(company.id, 'platform.view');
    expect(rows).toHaveLength(1);
    expect(rows[0].summary).toBe('SpendWise staff viewed your company');
    expect(rows[0].actorId).toBe(platform.id);
  });

  it('every non-GET is 403 READ_ONLY', async () => {
    const post = await request(app).post('/api/vendors').set(asStaffView(company.id)).send({ name: 'Nope' });
    expect(post.status).toBe(403);
    expect(post.body.error.code).toBe('READ_ONLY');
    expect((await request(app).patch('/api/me').set(asStaffView(company.id)).send({ lastMerchantId: company.id })).status).toBe(403);
  });

  it("can't read another company, and can't use the staff routes", async () => {
    const res = await request(app).get('/api/vendors').set(asStaffView(other.id));
    expect(res.status).toBe(404);
    expect((await request(app).get('/api/platform/merchants').set({ Authorization: `Bearer ${token}` })).status).toBe(404);
  });

  it('ends at expiry (401)', async () => {
    await PlatformImpersonation.updateMany(
      { merchantId: company.id },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } },
    );
    expect((await request(app).get('/api/vendors').set(asStaffView(company.id))).status).toBe(401);
  });

  it('404 for an unknown company', async () => {
    const res = await request(app).post('/api/platform/impersonate/00000000-0000-4000-8000-000000000000').set(staff());
    expect(res.status).toBe(404);
  });
});

describe('every raw staff query logs its purpose', () => {
  const purposes = (spy: jest.SpyInstance) =>
    spy.mock.calls.filter((c) => c[1] === 'platform query').map((c) => (c[0] as { purpose: string; merchantId?: string }));

  it('pause and resume log the lock and the update, with the company id', async () => {
    const spy = jest.spyOn(logger, 'info');
    try {
      const resume = await request(app).post(`/api/platform/merchants/${paused.id}/resume`).set(staff()).send({ reason: REASON });
      expect(resume.status).toBe(200);
      const repause = await request(app).post(`/api/platform/merchants/${paused.id}/pause`).set(staff()).send({ reason: REASON });
      expect(repause.status).toBe(200);
      expect(purposes(spy)).toEqual(expect.arrayContaining([
        expect.objectContaining({ purpose: 'platform.resume.lock', merchantId: paused.id }),
        expect.objectContaining({ purpose: 'platform.resume.update', merchantId: paused.id }),
        expect.objectContaining({ purpose: 'platform.pause.lock', merchantId: paused.id }),
        expect.objectContaining({ purpose: 'platform.pause.update', merchantId: paused.id }),
      ]));
      // Only ids and the purpose: never the reason
      expect(JSON.stringify(spy.mock.calls)).not.toContain(REASON);
    } finally {
      spy.mockRestore();
    }
  });

  it('opening a read-only view logs the lookup and the record', async () => {
    const spy = jest.spyOn(logger, 'info');
    try {
      const res = await request(app).post(`/api/platform/impersonate/${other.id}`).set(staff());
      expect(res.status).toBe(200);
      expect(purposes(spy)).toEqual(expect.arrayContaining([
        expect.objectContaining({ purpose: 'platform.impersonate.lookup', merchantId: other.id }),
        expect.objectContaining({ purpose: 'platform.impersonate.record', merchantId: other.id }),
      ]));
    } finally {
      spy.mockRestore();
    }
  });
});

describe('tenant isolation on spend_records', () => {
  it('withTenant scopes spend_records to one company', async () => {
    expect(await withTenant(other.id, (db) => db.count(SpendRecord))).toBe(0);
    expect(await withTenant(company.id, (db) => db.count(SpendRecord))).toBe(1);
  });
});
