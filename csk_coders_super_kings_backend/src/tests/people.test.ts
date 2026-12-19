import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, AppSeat, AuditLog, Employee, Notification, Recommendation } from '../models';
import type { Role } from '../models/Membership';
import { acmeSpec, seedCompany } from '../seeds/company';
import { addPeopleDemoData, finishBoardUsage } from '../seeds/people';
import { seedUsage } from '../seeds/usage';
import { matchPeople, accountKey } from '../services/people/identity';
import { LEAVER_GRACE_DAYS } from '../services/people/people.service';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

// People on the demo seed: filters (leavers with 120 seats, moved), list, detail, seats sent for approval + undo,
// identity matching, RLS, roles and validation.

type User = Awaited<ReturnType<typeof createUser>>;
type Company = Awaited<ReturnType<typeof createCompany>>;
let acme: Company;
let nova: Company;
let empty: Company;
const users: Partial<Record<Role | 'FINANCE2' | 'novaAdmin' | 'emptyAdmin', User>> = {};
const userIds: string[] = [];
const u = (k: keyof typeof users) => users[k]!;
const as = (user: User, merchantId: string) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const list = (query = '', user = u('VIEWER'), merchantId = acme.id) =>
  request(app).get(`/api/people${query}`).set(as(user, merchantId));
const detail = (id: string, user = u('VIEWER'), merchantId = acme.id) =>
  request(app).get(`/api/people/${id}`).set(as(user, merchantId));
const send = (id: string, subscriptionIds: string[], user = u('FINANCE'), merchantId = acme.id) =>
  request(app).post(`/api/recommendations/from-person/${id}`).set(as(user, merchantId)).send({ subscriptionIds });
const undo = (id: string, approvalIds: string[], user = u('FINANCE')) =>
  request(app).post(`/api/recommendations/from-person/${id}/undo`).set(as(user, acme.id)).send({ approvalIds });

interface Row { id: string; name: string; team: string | null; appsCount: number; yearlyCost: { value: number; formatted: string }; status: string; tag: string }
interface SeatApp { subscriptionId: string; app: string; usage: string; action: string; lastUsedDays: number | null; cost: { value: number }; idea: { id: string; status: string } | null }

const smallSpec = (slug: string) => ({ slug, people: 60, apps: 24, vendors: 6, seats: 300, usedPct: 0.78, spend: 3_820_000, savings: [] });
const idOf = async (name: string) => ((await list(`?search=${encodeURIComponent(name)}`)).body.items as Row[]).find((r) => r.name === name)!.id;
let acmePeople = 0;

beforeAll(async () => {
  acme = await createCompany('acme-people');
  nova = await createCompany('nova-people');
  empty = await createCompany('empty-people');
  for (const role of ['OWNER', 'ADMIN', 'PROCUREMENT', 'FINANCE', 'APP_OWNER', 'VIEWER'] as Role[]) {
    users[role] = await createUser({ memberships: [{ merchantId: acme.id, role }] });
    userIds.push(users[role]!.id);
  }
  users.FINANCE2 = await createUser({ memberships: [{ merchantId: acme.id, role: 'FINANCE' }] });
  users.novaAdmin = await createUser({ memberships: [{ merchantId: nova.id, role: 'ADMIN' }] });
  users.emptyAdmin = await createUser({ memberships: [{ merchantId: empty.id, role: 'ADMIN' }] });
  userIds.push(users.FINANCE2.id, users.novaAdmin.id, users.emptyAdmin.id);

  const now = Date.now();
  await withTenant(acme.id, async (db) => {
    await seedCompany(db, acmeSpec(), now);
    await addPeopleDemoData(db, { board: true, leaverSeats: 120 });
    await seedUsage(db);
    await finishBoardUsage(db);
    acmePeople = await db.count(Employee);
  });
  await withTenant(nova.id, async (db) => {
    await seedCompany(db, smallSpec('nova'), now);
    await addPeopleDemoData(db, { moved: 2 });
    // A name only Nova has
    const firstEmp = await db.findOne(Employee).sort({ email: 1 });
    if (firstEmp) await db.updateOne(Employee, { _id: firstEmp.id }, { $set: { name: 'Zara Nova-Only' } });
  });
}, 300_000);

afterAll(async () => {
  await cleanup([acme.id, nova.id, empty.id], userIds);
  await closeDb();
});

describe('GET /api/people: filters on the demo seed', () => {
  it('lists everyone, with the header figures', async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(acmePeople);
    expect(res.body.header.people).toBe(acmePeople);
    expect(res.body.header.activeThisMonth).toBeGreaterThan(0);
    expect(res.body.header.activeThisMonth).toBeLessThanOrEqual(acmePeople);
    expect(res.body.counts.all).toBe(acmePeople);
    expect(res.body.items).toHaveLength(25);
    expect(res.body.sampleData).toBe(false);
  });

  it(`leavers past the ${LEAVER_GRACE_DAYS}-day grace still hold exactly 120 seats`, async () => {
    const res = await list('?filter=left_with_seats&limit=100');
    expect(res.status).toBe(200);
    let items: Row[] = res.body.items;
    let cursor: string | null = res.body.nextCursor;
    while (cursor) {
      const next = await list(`?filter=left_with_seats&limit=100&cursor=${cursor}`);
      items = items.concat(next.body.items);
      cursor = next.body.nextCursor;
    }
    expect(items.reduce((n, r) => n + r.appsCount, 0)).toBe(120);
    expect(items.every((r) => r.tag === 'LEFT' && r.status === 'LEFT')).toBe(true);
    expect(res.body.counts.leftWithSeats).toBe(items.length);
  });

  it('a leaver inside the grace period is not listed yet', async () => {
    const neha = await idOf('Neha J.');
    const daysAgoIso = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10);
    await withTenant(acme.id, (db) => db.updateOne(Employee, { _id: neha }, { $set: { leftOn: daysAgoIso(3) } }));
    const res = await list('?filter=left_with_seats&search=neha');
    expect(res.body.total).toBe(0);
    await withTenant(acme.id, (db) => db.updateOne(Employee, { _id: neha }, { $set: { leftOn: daysAgoIso(22) } }));
    expect((await list('?filter=left_with_seats&search=neha')).body.total).toBe(1);
  });

  it('moved team: 38 people plus Sameer, each tagged and with their old team', async () => {
    const res = await list('?filter=moved&limit=100');
    expect(res.body.total).toBe(39);
    expect((res.body.items as Row[]).every((r) => r.tag === 'MOVED' || r.tag === 'LEFT')).toBe(true);
    const sameer = await detail(await idOf('Sameer K.'));
    expect(sameer.body.statusLabel).toBe('Moved from Design');
    expect(sameer.body.person.previousTeam).toBe('Design');
    expect(sameer.body.tag).toBe('MOVED');
  });

  it('unused and inactive30 agree with direct DB counts', async () => {
    const res = await list();
    const inactive = await withTenant(acme.id, async (db) => {
      const cutoff = new Date(Date.now() - 30 * 86_400_000);
      const [activeEmployees, liveApps, seats] = await Promise.all([
        db.find(Employee, { status: 'ACTIVE' }).select('_id').lean(),
        db.find(App, { status: { $ne: 'RETIRED' } }).select('_id').lean(),
        db.find(AppSeat).select('employeeId appId lastActiveAt').lean(),
      ]);
      const liveAppIds = new Set(liveApps.map((a) => a._id));
      const hasLiveSeat = new Set<string>();
      const hasRecentSeat = new Set<string>();
      for (const s of seats) {
        if (!liveAppIds.has(s.appId)) continue;
        hasLiveSeat.add(s.employeeId);
        if (s.lastActiveAt && new Date(s.lastActiveAt) >= cutoff) hasRecentSeat.add(s.employeeId);
      }
      return activeEmployees.filter((e) => hasLiveSeat.has(e._id) && !hasRecentSeat.has(e._id)).length;
    });
    expect(res.body.counts.inactive30).toBe(inactive);
    expect((await list('?filter=inactive30')).body.total).toBe(inactive);
    const unused = await list('?filter=unused');
    expect(unused.body.total).toBe(res.body.counts.unused);
    expect((unused.body.items as Row[]).every((r) => r.tag === 'UNUSED' || r.tag === 'MOVED')).toBe(true);
  });
});

describe('GET /api/people: search, paging, tags', () => {
  it('finds people by name, email, team or old email; % is literal', async () => {
    expect((await list('?search=KARAN')).body.items[0].name).toBe('Karan M.');
    expect((await list('?search=karan%40')).body.total).toBe(1);
    expect((await list('?search=design')).body.total).toBeGreaterThanOrEqual(1);
    const empWithAlias = await withTenant(acme.id, (db) =>
      db.findOne(Employee, { 'aliases.0': { $exists: true }, name: { $not: /\.$/ } }),
    );
    expect((await list(`?search=${encodeURIComponent(empWithAlias!.aliases[0]!)}`)).body.total).toBe(1);
    expect((await list('?search=%25')).body.total).toBe(0);
  });

  it('the cursor visits everyone exactly once, in name order', async () => {
    const seen = new Set<string>();
    let cursor: string | null = null;
    let prev = '';
    do {
      const res = await list(`?limit=100${cursor ? `&cursor=${cursor}` : ''}`);
      expect(res.status).toBe(200);
      for (const r of res.body.items as Row[]) {
        expect(seen.has(r.id)).toBe(false);
        expect(r.name.toLowerCase() >= prev).toBe(true);
        prev = r.name.toLowerCase();
        seen.add(r.id);
      }
      cursor = res.body.nextCursor;
    } while (cursor);
    expect(seen.size).toBe(acmePeople);
  }, 120_000);

  it('tags the board people as on the design board', async () => {
    const tag = async (name: string) => ((await list(`?search=${encodeURIComponent(name)}`)).body.items as Row[]).find((r) => r.name === name)!;
    expect((await tag('Ananya R.')).tag).toBe('ALL_IN_USE');
    expect(await tag('Karan M.')).toMatchObject({ team: 'Marketing', appsCount: 6, tag: 'UNUSED' });
    expect(await tag('Neha J.')).toMatchObject({ appsCount: 5, tag: 'LEFT', status: 'LEFT' });
    expect((await tag('Sameer K.')).tag).toBe('MOVED');
    expect((await tag('Divya P.')).tag).toBe('UNUSED');
  });
});

describe('GET /api/people/:id', () => {
  it("Karan: manager, figures, apps with how they're used and what to do", async () => {
    const res = await detail(await idOf('Karan M.'));
    expect(res.status).toBe(200);
    const b = res.body;
    expect(b.person.email).toMatch(/^karan@/);
    expect(b.person.manager.name).toBe('Priya N.');
    expect(b.tag).toBe('UNUSED');
    expect(b.kpis.apps).toBe(6);
    expect(b.kpis.unused.count).toBe(4);
    const apps: SeatApp[] = b.apps;
    const byName = (p: string) => apps.find((a) => a.app.toLowerCase().startsWith(p))!;
    expect(byName('miro')).toMatchObject({ usage: 'NOT_USED', action: 'SUGGEST_REMOVING', lastUsedDays: 118 });
    expect(byName('microsoft')).toMatchObject({ usage: 'IN_USE', action: 'KEEP' });
    expect(['RARELY_USED']).toContain(byName('creative').usage);
    expect(b.banner).toMatch(/^Karan hasn't used .+ in \d+ days\. Removing 4 unused seats saves ₹[\d,]+ a year\.$/);
    expect(b.freeable.count).toBe(4);
    expect(b.freeable.yearlySaving.value).toBe(b.kpis.unused.yearlyCost.value);
    expect(b.kpis.yearlyCost.value).toBe(apps.reduce((n, a) => n + a.cost.value, 0));
  });

  it("Neha (left): the leaver sentence, and every seat to remove or reassign", async () => {
    const res = await detail(await idOf('Neha J.'));
    expect(res.body.statusLabel).toMatch(/^Left on \d{1,2} \w{3} \d{4}$/);
    expect(res.body.banner).toMatch(/^Left on \d{1,2} \w{3} but still has 5 seats worth ₹[\d,.]+( L| Cr)? a year\.$/);
    expect((res.body.apps as SeatApp[]).every((a) => a.action === 'REMOVE_SEAT' || a.action === 'REASSIGN')).toBe(true);
  });

  it('404 for a Nova person in Acme (RLS), and for an unknown id', async () => {
    const novaId = ((await list('?search=Zara', u('novaAdmin'), nova.id)).body.items as Row[])[0].id;
    expect((await detail(novaId)).status).toBe(404);
    expect((await list('?search=Zara')).body.total).toBe(0);
    expect((await detail('00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await send(novaId, ['00000000-0000-4000-8000-000000000000'])).status).toBe(404);
  });

  it('a company with nobody yet gets an empty list', async () => {
    const res = await list('', u('emptyAdmin'), empty.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ items: [], total: 0, nextCursor: null });
  });
});

describe('POST /api/recommendations/from-person/:id', () => {
  it('sends Karan\'s unused seats for approval, skips them the second time, and undo takes them back', async () => {
    const karan = await idOf('Karan M.');
    const before = (await detail(karan)).body;
    const ids: string[] = before.freeable.subscriptionIds;
    const res = await send(karan, ids);
    expect(res.status).toBe(201);
    expect(res.body.ideas).toHaveLength(4);
    expect(res.body.approvals).toHaveLength(4);
    expect(res.body.total.value).toBe(before.freeable.yearlySaving.value);
    expect((res.body.ideas as { action: string }[]).every((i) => i.action === 'CANCEL' || i.action === 'REASSIGN')).toBe(true);

    const after = (await detail(karan)).body;
    expect((after.apps as SeatApp[]).filter((a) => a.idea?.status === 'IN_APPROVAL')).toHaveLength(4);
    expect(after.freeable.count).toBe(0);
    expect((await send(karan, ids)).status).toBe(409);

    // Audit: ids and counts only
    const audits = await withTenant(acme.id, (db) => db.find(AuditLog, { action: 'recommendation.from_person' }));
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0].meta)).not.toMatch(/@/);
    // The first approver is told
    const notes = await withTenant(acme.id, (db) => db.find(Notification, { type: 'approval.create' }));
    expect(notes.length).toBeGreaterThan(0);

    const approvalIds = (res.body.approvals as { id: string }[]).map((a) => a.id);
    expect((await undo(karan, approvalIds, u('FINANCE2'))).status).toBe(403);
    const back = await undo(karan, approvalIds);
    expect(back.status).toBe(200);
    expect(back.body.undone).toBe(4);
    const again = (await detail(karan)).body;
    expect(again.freeable.count).toBe(4);
    const ideas = await withTenant(acme.id, (db) => db.count(Recommendation, { fingerprint: { $in: ids.map((a) => `p:${karan}:${a}`) } }));
    expect(ideas).toBe(0);
  });

  it("Send all for a leaver: Neha's seats become ideas in approval", async () => {
    const neha = await idOf('Neha J.');
    const d = (await detail(neha)).body;
    const res = await send(neha, d.freeable.subscriptionIds, u('ADMIN'));
    expect(res.status).toBe(201);
    expect(res.body.ideas).toHaveLength(5);
  });

  it('422 for a seat the person does not hold', async () => {
    const ananya = await idOf('Ananya R.');
    const karan = (await detail(await idOf('Karan M.'))).body.apps as SeatApp[];
    const mine = new Set(((await detail(ananya)).body.apps as SeatApp[]).map((a) => a.subscriptionId));
    const notHers = karan.find((a) => !mine.has(a.subscriptionId))!;
    const res = await send(ananya, [notHers.subscriptionId]);
    expect(res.status).toBe(422);
    expect(res.body.error.code ?? res.body.code).toBe('NOT_THEIR_SEAT');
  });

  it('roles: VIEWER 403; APP_OWNER only for apps they own', async () => {
    const divya = await idOf('Divya P.');
    const d = (await detail(divya)).body;
    expect((await send(divya, d.freeable.subscriptionIds, u('VIEWER'))).status).toBe(403);
    expect((await send(divya, d.freeable.subscriptionIds, u('APP_OWNER'))).status).toBe(403);
  });

  it('validation: empty, too many, not a uuid, unknown keys', async () => {
    const divya = await idOf('Divya P.');
    expect((await send(divya, [])).status).toBe(400);
    expect((await send(divya, Array.from({ length: 51 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`))).status).toBe(400);
    expect((await send(divya, ['nope'])).status).toBe(400);
    const sneaky = await request(app).post(`/api/recommendations/from-person/${divya}`).set(as(u('FINANCE'), acme.id))
      .send({ subscriptionIds: ['00000000-0000-4000-8000-000000000001'], merchantId: nova.id });
    expect(sneaky.status).toBe(400);
    expect((await request(app).post('/api/recommendations/from-person/nope').set(as(u('FINANCE'), acme.id)).send({ subscriptionIds: [] })).status).toBe(400);
  });
});

describe('access and validation', () => {
  it('every role can read; data checks are for owners and admins', async () => {
    for (const role of ['OWNER', 'ADMIN', 'PROCUREMENT', 'FINANCE', 'APP_OWNER', 'VIEWER'] as Role[]) {
      expect((await list('', u(role))).status).toBe(200);
    }
    expect((await request(app).get('/api/people/unmatched').set(as(u('ADMIN'), acme.id))).status).toBe(200);
    expect((await request(app).get('/api/people/unmatched').set(as(u('VIEWER'), acme.id))).status).toBe(403);
    expect((await request(app).get('/api/people')).status).toBe(401);
    expect((await list('', u('novaAdmin'))).status).toBe(403);
  });

  it('400 for a bad filter, unknown key, limit over 100, bad cursor or non-uuid id', async () => {
    expect((await list('?filter=everyone')).status).toBe(400);
    expect((await list('?sort=name')).status).toBe(400);
    expect((await list('?limit=101')).status).toBe(400);
    expect((await list('?cursor=bad')).status).toBe(400);
    expect((await list(`?search=${'x'.repeat(101)}`)).status).toBe(400);
    expect((await detail('nope')).status).toBe(400);
  });
});

describe('identity matching', () => {
  it('matches by email, then old email, then name and team; the rest go to the data checks', async () => {
    const empWithAlias = await withTenant(acme.id, (db) =>
      db.findOne(Employee, { 'aliases.0': { $exists: true } }),
    );
    const accounts = [
      { email: 'KARAN@acme.example' },
      { email: empWithAlias!.aliases[0]!.toUpperCase() },
      { name: 'Ananya R.', team: 'design' },
      { email: 'ghost@elsewhere.example' },
    ];
    const found = await withTenant(acme.id, (db) => matchPeople(db, accounts, 'USAGE_IMPORT'));
    expect(found.size).toBe(3);
    expect(found.has(accountKey({ email: 'ghost@elsewhere.example' }))).toBe(false);
    await withTenant(acme.id, (db) => matchPeople(db, [{ email: 'ghost@elsewhere.example' }], 'USAGE_IMPORT'));
    const checks = await request(app).get('/api/people/unmatched').set(as(u('ADMIN'), acme.id));
    expect(checks.body.items.find((i: { email: string }) => i.email === 'ghost@elsewhere.example')).toMatchObject({ timesSeen: 2, source: 'USAGE_IMPORT' });
    const novaChecks = await request(app).get('/api/people/unmatched').set(as(u('novaAdmin'), nova.id));
    expect(novaChecks.body.items).toEqual([]);
  });
});
