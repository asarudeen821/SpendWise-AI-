import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, Application, AuditLog, Notification, Saving } from '../models';
import type { Role } from '../models/Membership';
import { discover, ingest } from '../services/applications/discovery.service';
import { linkSubscriptions } from '../services/applications/link';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

// Approve (creates a subscription), block or replace (tells users, adds a CONSOLIDATE idea),
// ask an owner, undo, add an app.

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const users: Partial<Record<Role | 'admin2' | 'novaAdmin', User>> = {};
const userIds: string[] = [];
const u = (k: keyof typeof users) => users[k]!;
const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const post = (path: string, body: object | undefined, user = u('PROCUREMENT'), merchantId = acme.id) =>
  request(app).post(`/api/applications${path}`).set(as(user, merchantId)).send(body);
const DAY = 24 * 3600 * 1000;

const ids: Record<string, string> = {};
const appId = (name: string) =>
  withTenant(acme.id, async (db) => (await db.findOne(Application, { name }))!.id);
const tx = <T>(fn: (db: Parameters<Parameters<typeof withTenant>[1]>[0]) => Promise<T>) => withTenant(acme.id, fn);

beforeAll(async () => {
  acme = await createCompany('acme-app-decisions');
  nova = await createCompany('nova-app-decisions');
  for (const role of ['OWNER', 'ADMIN', 'PROCUREMENT', 'FINANCE', 'APP_OWNER', 'VIEWER'] as Role[]) {
    users[role] = await createUser({ memberships: [{ merchantId: acme.id, role }] });
    userIds.push(users[role]!.id);
  }
  users.admin2 = await createUser({ memberships: [{ merchantId: acme.id, role: 'ADMIN' }] });
  users.novaAdmin = await createUser({ memberships: [{ merchantId: nova.id, role: 'ADMIN' }] });
  userIds.push(users.admin2.id, users.novaAdmin.id);

  const now = new Date();
  await tx(async (db) => {
    await db.create(App, { name: 'Confluence', category: 'Engineering', annualCost: 880_000, seatsPurchased: 300, seatsUsed: 250 });
    await db.create(App, { name: 'Jira', category: 'Engineering', annualCost: 1_330_000, seatsPurchased: 300, seatsUsed: 280 });
    await linkSubscriptions(db);
    // Notion: 3 people sign in (one of them can sign in to SpendWise), 2 card payments = ₹50,000
    const at = (d: number) => new Date(now.getTime() - d * DAY);
    await ingest(db, [
      { source: 'SSO', provider: 'google', name: 'notion.so', email: u('APP_OWNER').email, occurredAt: at(3), ref: 's1' },
      { source: 'SSO', provider: 'google', name: 'notion.so', email: 'p0001@acme.example', occurredAt: at(4), ref: 's2' },
      { source: 'SSO', provider: 'google', name: 'notion.so', email: 'p0002@acme.example', occurredAt: at(5), ref: 's3' },
      { source: 'CARD', name: 'NOTION LABS INC*1', email: 'p0001@acme.example', amount: 25_000, occurredAt: at(6), ref: 'c1' },
      { source: 'CARD', name: 'NOTION LABS INC*2', email: 'p0002@acme.example', amount: 25_000, occurredAt: at(7), ref: 'c2' },
      { source: 'EXPENSE', name: 'Grammarly Premium', email: 'p0003@acme.example', amount: 10_000, occurredAt: at(8), ref: 'e1' },
      { source: 'EXPENSE', name: 'Grammarly Premium', email: 'p0004@acme.example', amount: 10_000, occurredAt: at(9), ref: 'e2' },
      { source: 'SSO', provider: 'google', name: 'trello.com', email: 'p0005@acme.example', occurredAt: at(2), ref: 's4' },
    ]);
    await discover(db, now, { tellAdmins: false });
  });
  await withTenant(nova.id, (db) => db.create(Application, { name: 'Slack', normalisedName: 'slack', status: 'APPROVED' }));
  for (const name of ['Notion', 'Grammarly Business', 'Trello', 'Confluence', 'Jira']) ids[name] = await appId(name);
  ids.novaSlack = await withTenant(nova.id, async (db) => (await db.findOne(Application))!.id);
}, 60_000);

afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('POST /api/applications/:id/approve', () => {
  it('approves: creates a subscription with that owner, tells the owner, audits; undo puts it back', async () => {
    const before = (await request(app).get('/api/nav/counts').set(as(u('ADMIN')))).body.subscriptions;
    const res = await post(`/${ids.Notion}/approve`, { ownerUserId: u('APP_OWNER').id });
    expect(res.status).toBe(200);
    expect(res.body.application).toMatchObject({ name: 'Notion', status: 'APPROVED', subscriptions: 1 });
    expect(res.body.application.foundBy).toEqual(expect.arrayContaining(['SSO', 'CARD', 'PROCUREMENT']));
    expect(res.body.subscription.name).toBe('Notion');
    // The card spend becomes the subscription's cost: counted once, not twice
    expect(res.body.application.yearlySpend.value).toBe(50_000);

    const sub = await tx((db) => db.findById(App, res.body.subscription.id));
    expect(sub).toMatchObject({ applicationId: ids.Notion, ownerUserId: u('APP_OWNER').id, annualCost: 50_000, seatsPurchased: 3, seatsUsed: 3 });
    expect((await request(app).get('/api/nav/counts').set(as(u('ADMIN')))).body.subscriptions).toBe(before + 1);

    const [audits, notes] = await tx((db) => Promise.all([
      db.find(AuditLog, { entityId: ids.Notion, action: 'application.approve' }),
      db.find(Notification, { userId: u('APP_OWNER').id, type: 'application.approved' }),
    ]));
    expect(audits).toHaveLength(1);
    expect(notes).toHaveLength(1);

    expect((await post(`/${ids.Notion}/approve`, { ownerUserId: u('APP_OWNER').id })).body.error.code).toBe('ALREADY_APPROVED');

    // Undo: only the person who decided
    expect((await post(`/${ids.Notion}/undo`, undefined, u('admin2'))).body.error.code).toBe('UNDO_EXPIRED');
    const undone = await post(`/${ids.Notion}/undo`, undefined);
    expect(undone.status).toBe(200);
    expect(undone.body.application).toMatchObject({ status: 'NOT_APPROVED', subscriptions: 0 });
    expect(undone.body.application.foundBy).not.toContain('PROCUREMENT');
    expect(await tx((db) => db.findById(App, res.body.subscription.id))).toBeNull();
    expect((await post(`/${ids.Notion}/undo`, undefined)).body.error.code).toBe('UNDO_EXPIRED');
  });

  it('the owner must be in this company; plan, seats and cost are checked', async () => {
    const r = await post(`/${ids['Grammarly Business']}/approve`, { ownerUserId: u('novaAdmin').id });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('OWNER_NOT_MEMBER');
    for (const body of [{}, { ownerUserId: 'x' }, { ownerUserId: u('OWNER').id, seats: 0 }, { ownerUserId: u('OWNER').id, yearlyCost: -1 },
      { ownerUserId: u('OWNER').id, merchantId: nova.id }]) {
      const res = await post(`/${ids['Grammarly Business']}/approve`, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect((await post('/not-a-uuid/approve', { ownerUserId: u('OWNER').id })).status).toBe(400);
  });

  it("only OWNER, ADMIN and PROCUREMENT decide; another company's app is not found", async () => {
    for (const role of ['FINANCE', 'APP_OWNER', 'VIEWER'] as const) {
      expect((await post(`/${ids['Grammarly Business']}/approve`, { ownerUserId: u('OWNER').id }, u(role))).status).toBe(403);
      expect((await post(`/${ids['Grammarly Business']}/flag`, { action: 'BLOCK' }, u(role))).status).toBe(403);
      expect((await post(`/${ids['Grammarly Business']}/ask-owner`, { ownerUserId: u('OWNER').id }, u(role))).status).toBe(403);
    }
    expect((await post(`/${ids.novaSlack}/approve`, { ownerUserId: u('OWNER').id })).status).toBe(404);
    expect((await post(`/${ids.Notion}/approve`, { ownerUserId: u('OWNER').id }, u('novaAdmin'))).status).toBe(403);
  });
});

describe('POST /api/applications/:id/flag', () => {
  it('REPLACE needs an approved alternative in this company', async () => {
    const none = await post(`/${ids.Notion}/flag`, { action: 'REPLACE' });
    expect(none.status).toBe(400);
    expect(none.body.error.fields.alternativeAppId).toBeDefined();
    for (const alt of [ids['Grammarly Business'], ids.Notion, ids.novaSlack]) {
      const r = await post(`/${ids.Notion}/flag`, { action: 'REPLACE', alternativeAppId: alt });
      expect(r.status).toBe(422);
      expect(r.body.error.code).toBe('ALTERNATIVE_NOT_APPROVED');
    }
    expect((await post(`/${ids.Notion}/flag`, { action: 'DELETE' })).status).toBe(400);
  });

  it('REPLACE: blocks it, tells its users and adds a CONSOLIDATE idea; undo removes the idea', async () => {
    const res = await post(`/${ids.Notion}/flag`, { action: 'REPLACE', alternativeAppId: ids.Confluence });
    expect(res.status).toBe(200);
    expect(res.body.application).toMatchObject({ status: 'BLOCKED', advice: 'Moving people to Confluence.' });
    expect(res.body.notified).toBe(3);
    expect(res.body.saving).toEqual({ id: res.body.savingId, amount: 50_000, formatted: '₹50,000' });

    const saving = await tx((db) => db.findById(Saving, res.body.savingId));
    expect(saving).toMatchObject({ type: 'CONSOLIDATE', status: 'OPEN', amount: 50_000, title: 'Consolidate Notion into Confluence' });
    const notes = await tx((db) => db.find(Notification, { type: 'application.flagged' }));
    expect(notes.map((n) => [n.userId, n.title])).toEqual([[u('APP_OWNER').id, 'Move from Notion to Confluence']]);

    expect((await post(`/${ids.Notion}/approve`, { ownerUserId: u('OWNER').id })).body.error.code).toBe('APP_BLOCKED');
    expect((await post(`/${ids.Notion}/flag`, { action: 'BLOCK' })).body.error.code).toBe('ALREADY_BLOCKED');

    expect((await post(`/${ids.Notion}/undo`, undefined)).body.application.status).toBe('NOT_APPROVED');
    expect(await tx((db) => db.findById(Saving, res.body.savingId))).toBeNull();
  });

  it('BLOCK adds no idea, even if an alternative is sent; an approved app cannot be blocked here', async () => {
    const res = await post(`/${ids.Trello}/flag`, { action: 'BLOCK', alternativeAppId: ids.Jira, note: 'Use Jira boards.' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ savingId: null, saving: null, notified: 1 });
    expect(res.body.application.status).toBe('BLOCKED');
    expect(res.body.application).toMatchObject({ flagAction: 'BLOCK', advice: 'Blocked. People who used it were told to stop.' });
    expect((await post(`/${ids.Jira}/flag`, { action: 'BLOCK' })).body.error.code).toBe('APP_APPROVED');
  });
});

describe('POST /api/applications/:id/ask-owner', () => {
  it('puts the app under review and tells that person', async () => {
    const res = await post(`/${ids['Grammarly Business']}/ask-owner`, { ownerUserId: u('FINANCE').id, note: 'Writers use it daily' });
    expect(res.status).toBe(200);
    expect(res.body.application.status).toBe('UNDER_REVIEW');
    expect(res.body.application.advice).toMatch(/^Owner asked for approval on /);
    expect(res.body.application.owner.id).toBe(u('FINANCE').id);
    const notes = await tx((db) => db.find(Notification, { userId: u('FINANCE').id, type: 'application.review' }));
    expect(notes).toHaveLength(1);
    expect((await post(`/${ids['Grammarly Business']}/ask-owner`, { ownerUserId: u('novaAdmin').id })).body.error.code)
      .toBe('OWNER_NOT_MEMBER');

    // Under review can still be approved. The subscription's cost replaces the card spend found before (not added to it)
    const approved = await post(`/${ids['Grammarly Business']}/approve`, { ownerUserId: u('FINANCE').id, seats: 5, yearlyCost: 30_000 });
    expect(approved.body.application).toMatchObject({ status: 'APPROVED', users: 2, yearlySpend: { value: 30_000 } });
  });
});

describe('POST /api/applications (add an app)', () => {
  it('adds an approved app with its subscription; a name already listed is a conflict', async () => {
    const res = await post('', { name: 'Linear', category: 'Engineering', ownerUserId: u('OWNER').id, seats: 40, yearlyCost: 96_000 });
    expect(res.status).toBe(201);
    expect(res.body.application).toMatchObject({ name: 'Linear', status: 'APPROVED', subscriptions: 1, foundVia: 'Procurement contract' });
    expect((await post('', { name: 'linear', ownerUserId: u('OWNER').id })).status).toBe(409);
    expect((await post('', { name: 'Figma', ownerUserId: u('OWNER').id }, u('VIEWER'))).status).toBe(403);
    expect((await post('', { name: '', ownerUserId: u('OWNER').id })).status).toBe(400);
  });
});
