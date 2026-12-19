import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App } from '../models';
import type { Role } from '../models/Membership';
import { ACME_SHADOW, NOVA_SHADOW, seedApplications } from '../seeds/applications';
import { acmeSpec, seedCompany } from '../seeds/company';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

// GET /api/applications on the demo seed: 94 apps (86 approved, 8 not), KPIs, chips, filters, paging.

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const users: Partial<Record<Role | 'novaAdmin', User>> = {};
const userIds: string[] = [];
const u = (k: keyof typeof users) => users[k]!;
const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const list = (query = '', user = u('VIEWER'), merchantId = acme.id) =>
  request(app).get(`/api/applications${query}`).set(as(user, merchantId));

interface Item {
  id: string;
  name: string;
  status: string;
  foundBy: string[];
  foundVia: string;
  users: number;
  subscriptions: number;
  yearlySpend: { value: number; formatted: string };
  freePlan: boolean;
  advice: string;
  alternative: { id: string; name: string; label: string } | null;
  owner: { id: string; name: string } | null;
  requestedBy: string | null;
}

beforeAll(async () => {
  acme = await createCompany('acme-applications');
  nova = await createCompany('nova-applications');
  for (const role of ['OWNER', 'ADMIN', 'PROCUREMENT', 'FINANCE', 'APP_OWNER', 'VIEWER'] as Role[]) {
    users[role] = await createUser({ memberships: [{ merchantId: acme.id, role }] });
    userIds.push(users[role]!.id);
  }
  users.novaAdmin = await createUser({ memberships: [{ merchantId: nova.id, role: 'ADMIN' }] });
  userIds.push(users.novaAdmin.id);

  const now = Date.now();
  await withTenant(acme.id, (db) => seedCompany(db, acmeSpec(), now));
  await withTenant(acme.id, (db) => seedApplications(db, { slug: 'acme', now, shadow: ACME_SHADOW }));
  await withTenant(nova.id, async (db) => {
    await seedCompany(db, { slug: 'nova', people: 60, apps: 24, vendors: 6, seats: 300, usedPct: 0.78, spend: 3_820_000, savings: [] }, now);
    const topApp = await App.findOne(db.scope({})).sort({ annualCost: -1 });
    if (topApp) await db.updateOne(App, { _id: topApp.id }, { $set: { name: 'Nova Secret App' } });
    await seedApplications(db, { slug: 'nova', now, shadow: NOVA_SHADOW });
  });
}, 180_000);

afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('GET /api/applications', () => {
  it('seed: 94 apps, 86 approved and 8 not, with the KPI strip and chip counts', async () => {
    const res = await list('?limit=100');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(94);
    expect(res.body.items).toHaveLength(94);
    expect(res.body.nextCursor).toBeNull();
    expect(res.body.kpis).toEqual({
      inUse: 94,
      paid: 86,
      freeOrPersonal: 8,
      approved: 86,
      notApproved: 8,
      notApprovedYearlySpend: { value: 340_000, formatted: '₹3.4 L' },
      overlapping: 5, // Notion, Canva Pro, Trello + Monday.com, Box
      foundThisMonth: 3, // Loom, ChatGPT Plus, Otter.ai
    });
    expect(res.body.counts).toEqual({ all: 94, approved: 86, notApproved: 7, underReview: 1, blocked: 0, sso: 3, card: 7 });
  });

  it('rows read as on the board; largest yearly spend first', async () => {
    const items = (await list('?limit=100')).body.items as Item[];
    const spends = items.map((i) => i.yearlySpend.value);
    expect([...spends].sort((a, b) => b - a)).toEqual(spends);

    const m365 = items[0];
    expect(m365).toMatchObject({
      name: 'Microsoft 365 E3', status: 'APPROVED', foundVia: 'Procurement contract', subscriptions: 1, users: 1624,
    });
    expect(items.find((i) => i.name === 'Salesforce Sales Cloud')?.yearlySpend.formatted).toBe('₹42 L');

    const by = (name: string) => items.find((i) => i.name === name)!;
    expect(by('Notion')).toMatchObject({
      status: 'NOT_APPROVED', foundVia: 'Google sign-in (37 people)', users: 37, subscriptions: 0,
      yearlySpend: { value: 110_000, formatted: '₹1.1 L' }, advice: 'Overlaps with Confluence, which you pay for.',
      alternative: { name: 'Confluence', label: 'Confluence' },
    });
    expect(by('Canva Pro')).toMatchObject({
      foundVia: 'Company card, 14 payments', users: 14, advice: 'Overlaps with Adobe Express in Creative Cloud.',
      alternative: { name: 'Creative Cloud for teams', label: 'Adobe' },
    });
    expect(by('Grammarly Business')).toMatchObject({ foundVia: 'Expense claims, 9 people', advice: 'No approved alternative.' });
    expect(by('Loom')).toMatchObject({ freePlan: true, users: 22, advice: 'Work videos stored in personal accounts.' });
    expect(by('Calendly')).toMatchObject({ status: 'UNDER_REVIEW', requestedBy: 'Ravi T.' });
    expect(by('Calendly').advice).toMatch(/^Owner asked for approval on \d{1,2} [A-Z][a-z]{2}\.$/);
    // No employee emails anywhere in the list
    expect(JSON.stringify(items)).not.toMatch(/@/);
  });

  it('filters by status, how it was found and search', async () => {
    const names = async (q: string) => ((await list(q)).body.items as Item[]).map((i) => i.name).sort();
    expect(await names('?status=NOT_APPROVED')).toEqual(
      ['Canva Pro', 'ChatGPT Plus', 'Grammarly Business', 'Loom', 'Notion', 'Otter.ai', 'Trello'],
    );
    expect(await names('?status=UNDER_REVIEW')).toEqual(['Calendly']);
    expect(await names('?foundBy=SSO')).toEqual(['Loom', 'Notion', 'Trello']);
    expect(await names('?q=canva')).toEqual(['Canva Pro']);
    const filtered = await list('?status=APPROVED&q=zoom');
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.kpis.inUse).toBe(94); // the KPI strip is for the whole company
  });

  it('pages through everything with the cursor', async () => {
    const seen = new Set<string>();
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res = await list(`?limit=25${cursor ? `&cursor=${cursor}` : ''}`);
      expect(res.status).toBe(200);
      for (const i of res.body.items as Item[]) seen.add(i.id);
      cursor = res.body.nextCursor;
      pages++;
    } while (cursor && pages < 10);
    expect(pages).toBe(4);
    expect(seen.size).toBe(94);
  });

  it('every role can read; validation errors are 400', async () => {
    for (const role of ['OWNER', 'ADMIN', 'PROCUREMENT', 'FINANCE', 'APP_OWNER'] as const) {
      expect((await list('?limit=1', u(role))).status).toBe(200);
    }
    expect((await list('?status=MAYBE')).status).toBe(400);
    expect((await list('?foundBy=EMAIL')).status).toBe(400);
    expect((await list('?limit=500')).status).toBe(400);
    expect((await list('?cursor=not-a-cursor')).body.error.code).toBe('VALIDATION_ERROR');
  });

  it("401 without a token; 403 for someone outside the company; another company's apps are invisible", async () => {
    expect((await request(app).get('/api/applications').set('X-Merchant-Id', acme.id)).status).toBe(401);
    expect((await list('', u('novaAdmin'), acme.id)).status).toBe(403);

    const novaRes = await list('?limit=100', u('novaAdmin'), nova.id);
    expect(novaRes.status).toBe(200);
    expect(novaRes.body.total).toBe(26); // 24 approved + 2 found
    const novaNames = (novaRes.body.items as Item[]).map((i) => i.name);
    expect(novaNames).toContain('Nova Secret App');
    expect(novaNames).not.toContain('Microsoft 365 E3');

    const acmeRes = await list('?limit=100');
    expect((acmeRes.body.items as Item[]).map((i) => i.name)).not.toContain('Nova Secret App');
  });
});

describe('GET /api/applications/options and the sidebar count', () => {
  it('owners are company members; alternatives are the approved apps', async () => {
    const res = await request(app).get('/api/applications/options').set(as(u('VIEWER')));
    expect(res.status).toBe(200);
    const ownerIds = (res.body.owners as { id: string; role: string }[]).map((o) => o.id);
    expect(ownerIds).toEqual(expect.arrayContaining([u('OWNER').id, u('PROCUREMENT').id, u('APP_OWNER').id]));
    expect(ownerIds).not.toContain(u('VIEWER').id);
    expect(ownerIds).not.toContain(u('novaAdmin').id);
    expect(res.body.alternatives).toHaveLength(86);
  });

  it('nav counts: 94 applications, 86 subscriptions', async () => {
    const res = await request(app).get('/api/nav/counts').set(as(u('ADMIN')));
    expect(res.body).toMatchObject({ applications: 94, subscriptions: 86 });
  });
});
