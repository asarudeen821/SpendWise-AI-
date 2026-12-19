import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, DiscoveryEvent, Notification } from '../models';
import type { Role } from '../models/Membership';
import { cleanRawName, matchApp } from '../services/applications/dictionary';
import { linkSubscriptions } from '../services/applications/link';
import { discoverApps } from '../worker/jobs/discoverApps';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

// Discovery: sign-ins and card / expense lines matched to a vendor dictionary create NOT_APPROVED apps.

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const users: Partial<Record<Role | 'novaAdmin', User>> = {};
const userIds: string[] = [];
const u = (k: keyof typeof users) => users[k]!;
const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const send = (events: object[], user = u('ADMIN'), merchantId = acme.id) =>
  request(app).post('/api/applications/discoveries').set(as(user, merchantId)).send({ events });
const listed = async (q: string, merchantId = acme.id, user = u('ADMIN')) =>
  (await request(app).get(`/api/applications${q}`).set(as(user, merchantId))).body;
const recently = (hours = 0.05) => new Date(Date.now() - hours * 3600 * 1000).toISOString();

beforeAll(async () => {
  acme = await createCompany('acme-discovery');
  nova = await createCompany('nova-discovery');
  for (const role of ['OWNER', 'ADMIN', 'PROCUREMENT'] as Role[]) {
    users[role] = await createUser({ memberships: [{ merchantId: acme.id, role }] });
    userIds.push(users[role]!.id);
  }
  users.novaAdmin = await createUser({ memberships: [{ merchantId: nova.id, role: 'ADMIN' }] });
  userIds.push(users.novaAdmin.id);
  await withTenant(acme.id, async (db) => {
    await db.create(App, { name: 'Confluence', annualCost: 880_000, seatsPurchased: 300, seatsUsed: 250 });
    await linkSubscriptions(db);
  });
});

afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('the vendor dictionary', () => {
  it('reads card statements, expense lines and sign-in names', () => {
    expect(cleanRawName('NOTION LABS INC*8841 SAN FRANCISCO')).toBe('notion labs');
    const cases: [string, string | null][] = [
      ['NOTION LABS INC*8841 SAN FRANCISCO', 'Notion'],
      ['CANVA* 04012 SYDNEY', 'Canva Pro'],
      ['OPENAI *CHATGPT SUBSCR', 'ChatGPT Plus'],
      ['app.loom.com/share', 'Loom'],
      ['dropbox.com', 'Dropbox'], // not Box
      ['POS MONDAY.COM 1234', 'Monday.com'],
      ['Microsoft 365', 'Microsoft 365 E3'],
      ['1Password', '1Password'],
      ['Corner Bakery', null],
    ];
    for (const [raw, name] of cases) expect([raw, matchApp(raw)?.name ?? null]).toEqual([raw, name]);
  });
});

describe('POST /api/applications/discoveries', () => {
  it('card spend to Notion shows up as NOT_APPROVED, found on cards; admins are told', async () => {
    const res = await send([
      { source: 'CARD', name: 'NOTION LABS INC*8841', email: 'P0001@acme.example', amount: 12_000, occurredAt: recently(), ref: 'card-1' },
    ]);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: 1, stored: 1, matched: 1 });
    expect(res.body.newApps.map((a: { name: string }) => a.name)).toEqual(['Notion']);

    const body = await listed('?status=NOT_APPROVED');
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      name: 'Notion', status: 'NOT_APPROVED', foundBy: ['CARD'], foundVia: 'Company card, 1 payment', users: 1,
      yearlySpend: { value: 12_000 }, alternative: { name: 'Confluence' },
    });
    expect(body.kpis.foundThisMonth).toBe(1);

    const notes = await withTenant(acme.id, (db) => db.find(Notification, { type: 'application.found' }));
    expect(notes.map((n) => n.userId).sort()).toEqual([u('ADMIN').id, u('OWNER').id].sort());

    const stored = await withTenant(acme.id, (db) => db.findOne(DiscoveryEvent, { externalRef: 'card-1' }));
    expect(stored?.employeeEmail).toBe('p0001@acme.example');
  });

  it('a sign-in adds SSO to the same app; sending the same lines again changes nothing', async () => {
    const res = await send([
      { source: 'SSO', provider: 'google', name: 'notion.so', email: 'p0002@acme.example', occurredAt: recently(0.04), ref: 'sso-1' },
      { source: 'CARD', name: 'NOTION LABS INC*8841', email: 'p0001@acme.example', amount: 12_000, occurredAt: recently(), ref: 'card-1' },
    ]);
    expect(res.body).toMatchObject({ received: 2, stored: 1, matched: 1, newApps: [] });
    const [notion] = (await listed('?q=notion')).items;
    expect(notion.foundBy).toEqual(['CARD', 'SSO']);
    expect(notion.foundVia).toBe('Google sign-in (1 person)');
    expect(notion.users).toBe(2);
    expect(notion.yearlySpend.value).toBe(12_000);
  });

  it('unknown names stay unmatched; card spend on an approved app keeps it approved', async () => {
    const res = await send([
      { source: 'CARD', name: 'CORNER BAKERY 0042', amount: 800, occurredAt: recently(), ref: 'card-2' },
      { source: 'CARD', name: 'ATLASSIAN CONFLUENCE*77', amount: 5_000, occurredAt: recently(), ref: 'card-3' },
    ]);
    expect(res.body).toMatchObject({ received: 2, stored: 2, matched: 1, newApps: [] });
    const [confluence] = (await listed('?q=confluence')).items;
    expect(confluence.status).toBe('APPROVED');
    expect(confluence.foundBy).toEqual(['PROCUREMENT', 'CARD']);
    expect((await listed('')).total).toBe(2);
  });

  it('only OWNER / ADMIN send lines; the body is checked; companies stay apart', async () => {
    const line = { source: 'CARD', name: 'Zapier', amount: 100, occurredAt: recently(), ref: 'z-1' };
    expect((await send([line], u('PROCUREMENT'))).status).toBe(403);
    expect((await send([])).status).toBe(400);
    expect((await send([{ ...line, source: 'FAX' }])).status).toBe(400);
    expect((await send([{ ...line, occurredAt: 'yesterday' }])).status).toBe(400);
    expect((await send(Array.from({ length: 1001 }, (_, i) => ({ ...line, ref: `z-${i}` })))).status).toBe(400);
    expect((await send([line], u('novaAdmin'), acme.id)).status).toBe(403);

    // Nova's line creates Nova's app only
    expect((await send([line], u('novaAdmin'), nova.id)).body.newApps).toHaveLength(1);
    expect((await listed('?q=zapier')).items).toHaveLength(0);
    expect((await listed('?q=zapier', nova.id, u('novaAdmin'))).items).toHaveLength(1);
  });
});

describe('the hourly discovery job', () => {
  it('matches lines left unmatched and links new subscriptions, company by company', async () => {
    await withTenant(acme.id, async (db) => {
      await db.create(
        DiscoveryEvent,
        { source: 'EXPENSE', rawName: 'Grammarly Premium', employeeEmail: 'p0009@acme.example',
          amount: 4_000, occurredAt: new Date(), externalRef: 'exp-9' },
      );
      await db.create(App, { name: 'Miro', annualCost: 310_000, seatsPurchased: 120, seatsUsed: 100 });
    });
    await discoverApps();
    const names = (await listed('?limit=100')).items.map((i: { name: string; status: string }) => `${i.name}:${i.status}`);
    expect(names).toEqual(expect.arrayContaining(['Grammarly Business:NOT_APPROVED', 'Miro:APPROVED']));
  });
});
