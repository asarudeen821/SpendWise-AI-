import crypto from 'crypto';
import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, AuditLog, Notification, Saving } from '../models';
import type { Role } from '../models/Membership';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const u = {} as Record<'admin' | 'finance' | 'procurement' | 'buyer2' | 'appOwner' | 'viewer' | 'novaAdmin', User>;
let appId: string;
let novaSavingId: string;
const userIds: string[] = [];

const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const mkSaving = (merchantId: string, values: Record<string, unknown> = {}) =>
  withTenant(merchantId, (db) =>
    db.create(Saving, { type: 'UNUSED_SEATS', title: 'Drop unused seats', amount: 386000, appId: null, ...values }),
  );
const auditsFor = (id: string) => withTenant(acme.id, (db) => db.find(AuditLog, { entityId: id }).sort({ createdAt: 1 }));
const notesFor = (user: User) => withTenant(acme.id, (db) => db.find(Notification, { userId: user.id }));
const post = (path: string, user: User, body: object = {}) => request(app).post(`/api/savings/${path}`).set(as(user)).send(body);

beforeAll(async () => {
  acme = await createCompany('sav-acme');
  nova = await createCompany('sav-nova');
  const mk = async (merchantId: string, role: Role) => {
    const x = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(x.id);
    return x;
  };
  u.admin = await mk(acme.id, 'ADMIN');
  u.finance = await mk(acme.id, 'FINANCE');
  u.procurement = await mk(acme.id, 'PROCUREMENT');
  u.buyer2 = await mk(acme.id, 'PROCUREMENT');
  u.appOwner = await mk(acme.id, 'APP_OWNER');
  u.viewer = await mk(acme.id, 'VIEWER');
  u.novaAdmin = await mk(nova.id, 'ADMIN');
  appId = (await withTenant(acme.id, (db) => db.create(App, { name: 'Slack', ownerUserId: u.appOwner.id }))).id;
  novaSavingId = (await mkSaving(nova.id, { title: 'Nova Secret Saving', amount: 999 })).id;
});
afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('auth + tenant gate', () => {
  it('401 / 400 / 403', async () => {
    expect((await request(app).get('/api/savings').set('X-Merchant-Id', acme.id)).status).toBe(401);
    expect((await request(app).get('/api/savings').set('Authorization', bearer(u.admin))).status).toBe(400);
    expect((await request(app).get('/api/savings').set(as(u.novaAdmin, acme.id))).status).toBe(403);
  });
});

describe('GET /api/savings', () => {
  let s1: Saving, s2: Saving;
  beforeAll(async () => {
    s1 = await mkSaving(acme.id, { title: 'List A', amount: 3860000, appId, type: 'DUPLICATE_APP' });
    s2 = await mkSaving(acme.id, { title: 'List B', amount: 120000, status: 'REJECTED' });
  });

  it('lists with money, app and decider; every role may read', async () => {
    const res = await request(app).get('/api/savings').set(as(u.viewer));
    expect(res.status).toBe(200);
    const a = res.body.items.find((x: { id: string }) => x.id === s1.id);
    expect(a).toMatchObject({
      title: 'List A', type: 'DUPLICATE_APP', status: 'OPEN', amount: 3860000, amountFormatted: '₹38.6 L',
      app: { id: appId, name: 'Slack' }, decidedBy: null, decidedAt: null,
    });
    for (const user of [u.admin, u.finance, u.procurement, u.appOwner]) {
      expect((await request(app).get('/api/savings').set(as(user))).status).toBe(200);
    }
  });

  it('filters by status, type and app', async () => {
    const byStatus = await request(app).get('/api/savings?status=REJECTED').set(as(u.admin));
    expect(byStatus.body.items.map((x: { id: string }) => x.id)).toEqual([s2.id]);
    const byType = await request(app).get('/api/savings?type=DUPLICATE_APP').set(as(u.admin));
    expect(byType.body.items.map((x: { id: string }) => x.id)).toEqual([s1.id]);
    const byApp = await request(app).get(`/api/savings?appId=${appId}`).set(as(u.admin));
    expect(byApp.body.items.map((x: { id: string }) => x.id)).toEqual([s1.id]);
  });

  it("RLS: another company's savings are invisible", async () => {
    const res = await request(app).get('/api/savings').set(as(u.admin));
    expect(res.body.items.map((x: { title: string }) => x.title)).not.toContain('Nova Secret Saving');
    expect((await request(app).get(`/api/savings/${novaSavingId}`).set(as(u.admin))).status).toBe(404);
  });

  it('paginates, and 400s on bad filters', async () => {
    const p1 = await request(app).get('/api/savings?limit=1').set(as(u.admin));
    expect(p1.body.items).toHaveLength(1);
    expect(p1.body.nextCursor).toEqual(expect.any(String));
    const p2 = await request(app).get(`/api/savings?limit=1&cursor=${p1.body.nextCursor}`).set(as(u.admin));
    expect(p2.body.items[0].id).not.toBe(p1.body.items[0].id);
    for (const qs of ['limit=0', 'status=NOPE', 'type=NOPE', 'appId=x', 'cursor=junk']) {
      expect((await request(app).get(`/api/savings?${qs}`).set(as(u.admin))).status).toBe(400);
    }
  });

  it('GET /:id: 200, 404 (missing / other company), 400 (bad id)', async () => {
    expect((await request(app).get(`/api/savings/${s1.id}`).set(as(u.viewer))).body.title).toBe('List A');
    expect((await request(app).get(`/api/savings/${crypto.randomUUID()}`).set(as(u.admin))).status).toBe(404);
    expect((await request(app).get('/api/savings/nope').set(as(u.admin))).status).toBe(400);
  });
});

describe('GET /api/savings/summary', () => {
  it('totals by status; "found" excludes rejected; RLS keeps other companies out', async () => {
    const co = await createCompany('sav-summary');
    const user = await createUser({ memberships: [{ merchantId: co.id, role: 'FINANCE' }] });
    userIds.push(user.id);
    await mkSaving(co.id, { amount: 1000000 });
    await mkSaving(co.id, { amount: 2860000 });
    await mkSaving(co.id, { amount: 500000, status: 'APPROVED' });
    await mkSaving(co.id, { amount: 70000, status: 'IMPLEMENTED' });
    await mkSaving(co.id, { amount: 900000, status: 'REJECTED' });

    const res = await request(app).get('/api/savings/summary').set(as(user, co.id));
    expect(res.status).toBe(200);
    expect(res.body.byStatus.OPEN).toEqual({ count: 2, amount: 3860000, amountFormatted: '₹38.6 L' });
    expect(res.body.byStatus.APPROVED).toMatchObject({ count: 1, amount: 500000 });
    expect(res.body.byStatus.REJECTED).toMatchObject({ count: 1, amount: 900000 });
    expect(res.body.found).toBe(3860000 + 500000 + 70000);
    expect(res.body.foundFormatted).toBe('₹44.3 L');
    await cleanup([co.id], []);
  });

  it('an empty company has zeros; 401 without a token', async () => {
    const co = await createCompany('sav-empty');
    const user = await createUser({ memberships: [{ merchantId: co.id, role: 'VIEWER' }] });
    userIds.push(user.id);
    const res = await request(app).get('/api/savings/summary').set(as(user, co.id));
    expect(res.body).toMatchObject({ found: 0, foundFormatted: '₹0', byStatus: { OPEN: { count: 0, amount: 0 } } });
    expect((await request(app).get('/api/savings/summary')).status).toBe(401);
    await cleanup([co.id], []);
  });
});

describe('POST /api/savings/:id/approve', () => {
  it('FINANCE approves: status, decider, note; audited; app owner + procurement notified (not the actor)', async () => {
    const s = await mkSaving(acme.id, { title: 'Approve me', appId, amount: 386000 });
    const res = await post(`${s.id}/approve`, u.finance, { note: 'Go ahead' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'APPROVED', decisionNote: 'Go ahead', decidedBy: { id: u.finance.id } });
    expect(new Date(res.body.decidedAt).getTime()).toBeGreaterThan(Date.now() - 60_000);

    const logs = await auditsFor(s.id);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ action: 'saving.approve', actorId: u.finance.id, merchantId: acme.id, entityType: 'Saving' });
    expect(logs[0].meta).toMatchObject({ from: 'OPEN', to: 'APPROVED', amount: 386000, note: 'Go ahead' });

    for (const buyer of [u.procurement, u.buyer2, u.appOwner]) {
      const notes = (await notesFor(buyer)).filter((n) => n.link === `/savings/${s.id}`);
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatchObject({ type: 'saving.approved', title: 'Saving approved: Approve me', readAt: null });
      expect(notes[0].body).toContain('₹3.9 L');
    }
    expect((await notesFor(u.finance)).filter((n) => n.link === `/savings/${s.id}`)).toHaveLength(0); // not the actor
    expect((await notesFor(u.viewer)).filter((n) => n.link === `/savings/${s.id}`)).toHaveLength(0);
  });

  it('OWNER/ADMIN may approve; the note is optional', async () => {
    const s = await mkSaving(acme.id);
    const res = await post(`${s.id}/approve`, u.admin);
    expect(res.status).toBe(200);
    expect(res.body.decisionNote).toBeNull();
  });

  it('403 for PROCUREMENT, APP_OWNER and VIEWER; the saving stays OPEN', async () => {
    const s = await mkSaving(acme.id);
    for (const user of [u.procurement, u.appOwner, u.viewer]) {
      const res = await post(`${s.id}/approve`, user);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    expect(await withTenant(nova.id, (db) => db.findById(Saving, s.id))).toBeNull(); // hidden by tenant scope
    expect((await request(app).get(`/api/savings/${s.id}`).set(as(u.admin))).body.status).toBe('OPEN');
  });

  it('422 INVALID_TRANSITION when not OPEN (approved twice, rejected, implemented)', async () => {
    const s = await mkSaving(acme.id);
    expect((await post(`${s.id}/approve`, u.finance)).status).toBe(200);
    const again = await post(`${s.id}/approve`, u.finance);
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('INVALID_TRANSITION');
    for (const status of ['REJECTED', 'IMPLEMENTED']) {
      const done = await mkSaving(acme.id, { status });
      expect((await post(`${done.id}/approve`, u.finance)).status).toBe(422);
    }
    expect(await auditsFor(s.id)).toHaveLength(1); // the refused attempt left no audit row
  });

  it('two simultaneous decisions: exactly one wins', async () => {
    const s = await mkSaving(acme.id);
    const [a, b] = await Promise.all([post(`${s.id}/approve`, u.finance), post(`${s.id}/reject`, u.admin, { note: 'no thanks' })]);
    expect([a.status, b.status].sort()).toEqual([200, 422]);
    expect(await auditsFor(s.id)).toHaveLength(1);
  });

  it('404 for another company\'s saving (RLS) or a missing one; 400 for a bad id / note too long / unknown keys', async () => {
    expect((await post(`${novaSavingId}/approve`, u.finance)).status).toBe(404);
    expect((await post(`${crypto.randomUUID()}/approve`, u.finance)).status).toBe(404);
    expect((await post('nope/approve', u.finance)).status).toBe(400);
    const s = await mkSaving(acme.id);
    expect((await post(`${s.id}/approve`, u.finance, { note: 'x'.repeat(1001) })).status).toBe(400);
    expect((await post(`${s.id}/approve`, u.finance, { status: 'IMPLEMENTED' })).status).toBe(400);
    expect((await request(app).get(`/api/savings/${novaSavingId}`).set(as(u.novaAdmin, nova.id))).body.status).toBe('OPEN'); // untouched
  });
});

describe('POST /api/savings/:id/reject', () => {
  it('records the reason and tells the app owner (only)', async () => {
    const s = await mkSaving(acme.id, { title: 'Reject me', appId });
    const res = await post(`${s.id}/reject`, u.finance, { note: 'Team still needs those seats' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'REJECTED', decisionNote: 'Team still needs those seats', decidedBy: { id: u.finance.id } });
    expect((await auditsFor(s.id))[0]).toMatchObject({ action: 'saving.reject' });

    const owner = (await notesFor(u.appOwner)).filter((n) => n.link === `/savings/${s.id}`);
    expect(owner).toHaveLength(1);
    expect(owner[0].body).toContain('Team still needs those seats');
    expect((await notesFor(u.procurement)).filter((n) => n.link === `/savings/${s.id}`)).toHaveLength(0);
  });

  it('400 without a reason (missing, blank or too short)', async () => {
    const s = await mkSaving(acme.id);
    for (const body of [{}, { note: '' }, { note: '  ' }, { note: 'no' }]) {
      const res = await post(`${s.id}/reject`, u.finance, body);
      expect(res.status).toBe(400);
      expect(res.body.error.fields.note).toBeDefined();
    }
    expect((await request(app).get(`/api/savings/${s.id}`).set(as(u.admin))).body.status).toBe('OPEN');
  });

  it('403 for PROCUREMENT / VIEWER; 422 when not OPEN; 404 across companies', async () => {
    const s = await mkSaving(acme.id);
    expect((await post(`${s.id}/reject`, u.procurement, { note: 'because' })).status).toBe(403);
    expect((await post(`${s.id}/reject`, u.viewer, { note: 'because' })).status).toBe(403);
    const done = await mkSaving(acme.id, { status: 'APPROVED' });
    expect((await post(`${done.id}/reject`, u.finance, { note: 'changed my mind' })).status).toBe(422);
    expect((await post(`${novaSavingId}/reject`, u.finance, { note: 'because' })).status).toBe(404);
  });
});

describe('POST /api/savings/:id/implement', () => {
  it('PROCUREMENT marks an APPROVED saving implemented; the approver is told; the approver stays on record', async () => {
    const s = await mkSaving(acme.id, { title: 'Do it' });
    await post(`${s.id}/approve`, u.finance);
    const res = await post(`${s.id}/implement`, u.procurement, { note: 'Seats cancelled' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'IMPLEMENTED', decidedBy: { id: u.finance.id }, decisionNote: 'Seats cancelled' });
    expect((await auditsFor(s.id)).map((l) => l.action)).toEqual(['saving.approve', 'saving.implement']);
    const told = (await notesFor(u.finance)).filter((n) => n.link === `/savings/${s.id}`);
    expect(told).toHaveLength(1);
    expect(told[0].type).toBe('saving.implemented');
  });

  it('422 unless APPROVED (open, rejected, already implemented)', async () => {
    for (const status of ['OPEN', 'REJECTED', 'IMPLEMENTED']) {
      const s = await mkSaving(acme.id, { status });
      const res = await post(`${s.id}/implement`, u.procurement);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('INVALID_TRANSITION');
    }
  });

  it('403 for FINANCE, APP_OWNER, VIEWER; 404 across companies; 400 for bad input', async () => {
    const s = await mkSaving(acme.id, { status: 'APPROVED' });
    for (const user of [u.finance, u.appOwner, u.viewer]) expect((await post(`${s.id}/implement`, user)).status).toBe(403);
    expect((await post(`${novaSavingId}/implement`, u.procurement)).status).toBe(404);
    expect((await post('nope/implement', u.procurement)).status).toBe(400);
    expect((await post(`${s.id}/implement`, u.procurement, { note: 'x'.repeat(2000) })).status).toBe(400);
  });
});
