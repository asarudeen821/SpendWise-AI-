import request from 'supertest';
import app from '../app';
import { outbox } from '../lib/mailer';
import { withTenant, type TenantDb } from '../lib/tenant';
import { App, AuditLog, Contract, Merchant, Notification, Recommendation, RenewalDecision, SpendRecord, Subscription, Vendor } from '../models';
import type { Role } from '../models/Membership';
import { escapeText, fold } from '../services/renewals/ics';
import { syncFromApps } from '../services/subscriptions.service';
import { remindCompany, renewalReminders } from '../worker/jobs/renewalReminders';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

// Renewals on a small fixture whose dates are relative to the company's own today (Asia/Kolkata):
// notice maths, past notice dates, windows and chips, suggestions, decisions (+ approval, undo), .ics,
// the reminder job, RLS, roles and validation.

type User = Awaited<ReturnType<typeof createUser>>;
type Company = Awaited<ReturnType<typeof createCompany>>;
let acme: Company;
let nova: Company;
let paused: Company;
const users: Partial<Record<Role | 'FINANCE2' | 'novaAdmin' | 'pausedAdmin', User>> = {};
const userIds: string[] = [];
const u = (k: keyof typeof users) => users[k]!;
const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });

const list = (query = '', user = u('VIEWER'), merchantId = acme.id) => request(app).get(`/api/renewals${query}`).set(as(user, merchantId));
const ics = (id: string, user = u('VIEWER'), merchantId = acme.id) => request(app).get(`/api/renewals/${id}/ics`).set(as(user, merchantId));
const decide = (id: string, body: object, user = u('FINANCE'), merchantId = acme.id) =>
  request(app).post(`/api/renewals/${id}/decision`).set(as(user, merchantId)).send(body);
const undo = (id: string, user = u('FINANCE')) => request(app).post(`/api/renewals/${id}/decision/undo`).set(as(user));

interface Item {
  id: string; kind: string; app: string; renewalDate: string; noticeDays: number; noticeDate: string; daysToNotice: number;
  daysToRenewal: number; noticePassed: boolean; usePct: number | null; priceChangePct: number | null; status: string; statusLabel: string;
  suggestion: { choice: string; seats: number | null; yearlySaving: { value: number } };
  owner: { id: string; name: string } | null; approval: { id: string; ref: string } | null;
  decision: { choice: string; decidedBy: { id: string; name: string } | null } | null;
}

const DAY = 86_400_000;
const todayIn = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
const plus = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const today = () => todayIn('Asia/Kolkata');

const ids: Record<string, string> = {};
const byId = async (id: string): Promise<Item> => ((await list('?window=all&limit=100')).body.items as Item[]).find((i) => i.id === id)!;

/** One app with a subscription renewing `days` from today. `used` = seats used (no seat list). */
async function addApp(db: TenantDb, vendorId: string, a: { key: string; name: string; seats: number; used: number; cost: number; days: number; notice?: number; ownerId?: string }) {
  const row = await db.create(App, {
    vendorId, name: a.name, annualCost: a.cost, seatsPurchased: a.seats, seatsUsed: a.used,
    renewalDate: plus(today(), a.days), ownerUserId: a.ownerId ?? null,
  });
  ids[a.key] = row.id;
  return row;
}

async function setSubs(db: TenantDb, notices: Record<string, number>) {
  await syncFromApps(db);
  for (const [key, notice] of Object.entries(notices)) {
    await db.updateMany(Subscription, { appId: ids[key] }, { $set: { noticeDays: notice } });
  }
}

beforeAll(async () => {
  acme = await createCompany('acme-renewals');
  nova = await createCompany('nova-renewals');
  paused = await createCompany('paused-renewals', true);
  for (const role of ['OWNER', 'ADMIN', 'PROCUREMENT', 'FINANCE', 'APP_OWNER', 'VIEWER'] as Role[]) {
    users[role] = await createUser({ memberships: [{ merchantId: acme.id, role }] });
    userIds.push(users[role]!.id);
  }
  users.FINANCE2 = await createUser({ memberships: [{ merchantId: acme.id, role: 'FINANCE' }] });
  users.novaAdmin = await createUser({ memberships: [{ merchantId: nova.id, role: 'ADMIN' }] });
  users.pausedAdmin = await createUser({ memberships: [{ merchantId: paused.id, role: 'PROCUREMENT' }] });
  userIds.push(users.FINANCE2.id, users.novaAdmin.id, users.pausedAdmin.id);

  await withTenant(acme.id, async (db) => {
    const v = await db.create(Vendor, { name: 'Acme Supplier' });
    await addApp(db, v.id, { key: 'zoom', name: 'Zoom Test', seats: 100, used: 41, cost: 640_000, days: 4 }); // notice 7: passed 3 days ago
    await addApp(db, v.id, { key: 'docusign', name: 'DocuSign Test', seats: 40, used: 15, cost: 270_000, days: 31 }); // notice tomorrow
    await addApp(db, v.id, { key: 'salesforce', name: 'Sales Cloud, Enterprise', seats: 100, used: 88, cost: 4_200_000, days: 42, ownerId: u('APP_OWNER').id });
    await addApp(db, v.id, { key: 'miro', name: 'Miro Test', seats: 100, used: 29, cost: 310_000, days: 47 });
    await addApp(db, v.id, { key: 'later', name: 'Later Test', seats: 100, used: 80, cost: 100_000, days: 75 });
    await addApp(db, v.id, { key: 'rise', name: 'Price Rise Test', seats: 100, used: 90, cost: 500_000, days: 80 });
    await addApp(db, v.id, { key: 'override', name: 'Override Test', seats: 100, used: 90, cost: 100_000, days: 20 });
    await addApp(db, v.id, { key: 'remind60', name: 'Remind Sixty Test', seats: 100, used: 90, cost: 100_000, days: 90 });
    await addApp(db, v.id, { key: 'decided7', name: 'Decided Seven Test', seats: 100, used: 90, cost: 100_000, days: 37 });
    await setSubs(db, { zoom: 7, docusign: 30, salesforce: 30, miro: 30, later: 30, rise: 30, override: 30, remind60: 30, decided7: 30 });

    // A contract linked to the app overrides the notice period
    await db.create(Contract, { vendorId: v.id, appId: ids.override, startDate: plus(today(), -345), endDate: plus(today(), 20), value: 100_000, noticeDays: 7 });
    // A contract with no app is a renewal of its own
    const c = await db.create(Contract, { vendorId: v.id, appId: null, reference: 'Support SA-1', startDate: plus(today(), -300), endDate: plus(today(), 50), value: 500_000 });
    ids.contract = c.id;
    // Price up 10% on last year
    const month = (back: number) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - back); return d.toISOString().slice(0, 10); };
    for (let b = 1; b <= 24; b++) {
      await db.create(SpendRecord, { appId: ids.rise, vendorId: v.id, amount: b <= 12 ? 44_000 : 40_000, periodStart: month(b) });
    }
    // Decided already: no reminder
    await db.create(RenewalDecision, { appId: ids.decided7, renewalDate: plus(today(), 37), choice: 'RENEW', decidedBy: u('OWNER').id });
  });
  await withTenant(nova.id, async (db) => {
    const v = await db.create(Vendor, { name: 'Nova Supplier' });
    await addApp(db, v.id, { key: 'nova', name: 'Nova Only Renewal', seats: 10, used: 5, cost: 100_000, days: 10 });
    await setSubs(db, {});
  });
  await withTenant(paused.id, async (db) => {
    const v = await db.create(Vendor, { name: 'Paused Supplier' });
    await addApp(db, v.id, { key: 'paused', name: 'Paused Renewal', seats: 10, used: 9, cost: 100_000, days: 31 }); // notice tomorrow
    await setSubs(db, { paused: 30 });
  });
}, 120_000);

afterAll(async () => {
  await cleanup([acme.id, nova.id, paused.id], userIds);
  await closeDb();
});

describe('notice date maths', () => {
  it('notice date = renewal date - notice days, counted from the company\'s today', async () => {
    const d = await byId(ids.docusign);
    expect(d.renewalDate).toBe(plus(today(), 31));
    expect(d.noticeDate).toBe(plus(today(), 1));
    expect(d.daysToNotice).toBe(1);
    expect(d.daysToRenewal).toBe(31);
    expect(d.status).toBe('NEEDS_DECISION');
    const res = await list('?window=60');
    expect(res.body.summary.needDecision.noticeTomorrow).toBeGreaterThanOrEqual(1);
  });

  it('a linked contract\'s notice period wins', async () => {
    const o = await byId(ids.override);
    expect(o.noticeDays).toBe(7);
    expect(o.noticeDate).toBe(plus(today(), 13));
  });

  it('uses the company\'s own time zone for "today"', async () => {
    for (const tz of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Kolkata']) {
      await Merchant.updateOne({ _id: acme.id }, { $set: { timeZone: tz } });
      const d = await byId(ids.docusign);
      const expected = Math.round((Date.parse(`${d.renewalDate}T00:00:00Z`) - Date.parse(`${todayIn(tz)}T00:00:00Z`)) / DAY);
      expect(d.daysToRenewal).toBe(expected);
    }
  });

  it('a contract with no app is listed as its own renewal', async () => {
    const c = await byId(ids.contract);
    expect(c.kind).toBe('CONTRACT');
    expect(c.app).toBe('Acme Supplier contract');
  });
});

describe('past notice date', () => {
  it('shows "renews automatically"', async () => {
    const z = await byId(ids.zoom);
    expect(z.noticePassed).toBe(true);
    expect(z.status).toBe('AUTO_RENEWS');
    expect(z.statusLabel).toBe('Notice date passed: renews automatically');
  });

  it('refuses a change, a cancel and the calendar file', async () => {
    for (const choice of ['CHANGE', 'CANCEL']) {
      const res = await decide(ids.zoom, { choice, seats: 50 });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('NOTICE_PASSED');
    }
    expect((await ics(ids.zoom)).status).toBe(422);
  });
});

describe('windows, chips, months and paging', () => {
  it('filters by window', async () => {
    const ids30 = ((await list('?window=30')).body.items as Item[]).map((i) => i.id);
    expect(ids30).toEqual(expect.arrayContaining([ids.zoom, ids.override]));
    expect(ids30).not.toContain(ids.docusign);
    const all = (await list('?window=all&limit=100')).body.items as Item[];
    expect(all.every((i) => i.daysToRenewal >= 0)).toBe(true);
    for (const w of ['30', '60', '90']) {
      const items = (await list(`?window=${w}&limit=100`)).body.items as Item[];
      expect(items.every((i) => i.daysToRenewal <= Number(w))).toBe(true);
    }
  });

  it('chip counts, months and totals agree with the items', async () => {
    const res = await list('?window=90&limit=100');
    const items = res.body.items as Item[];
    expect(res.body.summary.counts.all).toBe(items.length);
    expect(res.body.summary.counts.needsDecision).toBe(items.filter((i) => i.status === 'NEEDS_DECISION').length);
    expect(res.body.groups.reduce((n: number, g: { count: number }) => n + g.count, 0)).toBe(items.length);
    const needs = (await list('?window=90&status=needs_decision&limit=100')).body.items as Item[];
    expect(needs.length).toBe(res.body.summary.counts.needsDecision);
    expect(needs.every((i) => i.status === 'NEEDS_DECISION')).toBe(true);
  });

  it('the cursor covers every row once', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await list(`?window=all&limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      seen.push(...(res.body.items as Item[]).map((i) => i.id));
      cursor = res.body.nextCursor;
    } while (cursor);
    const total = (await list('?window=all')).body.total;
    expect(seen.length).toBe(total);
    expect(new Set(seen).size).toBe(total);
  });
});

describe('suggestions', () => {
  it('one per rule', async () => {
    expect((await byId(ids.miro)).suggestion.choice).toBe('CANCEL'); // 29%
    const d = await byId(ids.docusign); // 37%
    expect(d.suggestion.choice).toBe('RENEW_FEWER');
    expect(d.suggestion.seats).toBe(17); // ceil(15 x 1.1)
    expect((await byId(ids.salesforce)).suggestion.choice).toBe('RENEGOTIATE'); // ₹42 L
    const rise = await byId(ids.rise);
    expect(rise.priceChangePct).toBe(10);
    expect(rise.suggestion.choice).toBe('RENEGOTIATE');
    expect((await byId(ids.later)).suggestion.choice).toBe('RENEW');
  });
});

describe('the .ics file', () => {
  it('one all-day event on the notice date with a reminder 2 days before', async () => {
    const res = await ics(ids.salesforce);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/calendar/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename=".*-notice\.ics"/);
    const text = res.text;
    const s = await byId(ids.salesforce);
    expect(text).toContain(`DTSTART;VALUE=DATE:${s.noticeDate.replace(/-/g, '')}`);
    expect(text).toContain('TRIGGER:-P2D');
    expect(text).toContain('Sales Cloud\\, Enterprise');
    expect(text.split('\r\n').length).toBeGreaterThan(10);
    expect(text.replace(/\r\n/g, '')).not.toMatch(/\n/);
    expect(text.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  });

  it('escapes and folds', () => {
    expect(escapeText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    expect(fold('x'.repeat(160)).split('\r\n ').map((p) => p.length)).toEqual([75, 74, 11]);
  });

  it('the header button gets every notice date ahead in the window', async () => {
    const res = await request(app).get('/api/renewals/ics?window=90').set(as(u('VIEWER')));
    expect(res.status).toBe(200);
    expect((res.text.match(/BEGIN:VEVENT/g) ?? []).length).toBeGreaterThan(3);
    expect(res.text).not.toContain('Zoom Test'); // its notice date has passed
  });
});

describe('reminder job', () => {
  it('reminds 60, 30, 7 and 1 days before, once each, and skips decided rows and paused companies', async () => {
    outbox.length = 0;
    const first = await withTenant(acme.id, (db) => remindCompany(db, { name: acme.name, slug: acme.slug }));
    expect(first).toBe(2); // DocuSign (1 day) and Remind Sixty (60 days); Decided Seven is decided
    const again = await withTenant(acme.id, (db) => remindCompany(db, { name: acme.name, slug: acme.slug }));
    expect(again).toBe(0);
    const notes = await withTenant(acme.id, (db) => db.find(Notification, { type: 'renewal.reminder' }));
    expect(notes.some((n) => n.title.startsWith('Notice date for DocuSign Test is tomorrow'))).toBe(true);
    expect(notes.some((n) => n.title.startsWith('Notice date for Remind Sixty Test is in 60 days'))).toBe(true);
    expect(notes.every((n) => n.userId === u('PROCUREMENT').id)).toBe(true);
    const mail = outbox.find((m) => m.subject.includes('DocuSign Test'));
    expect(mail?.attachments?.[0]?.contentType).toMatch(/^text\/calendar/);

    await renewalReminders();
    const pausedNotes = await withTenant(paused.id, (db) => db.count(Notification, { type: 'renewal.reminder' }));
    expect(pausedNotes).toBe(0);
  });
});

describe('POST /api/renewals/:id/decision', () => {
  it('Change with fewer seats makes an idea and sends it for approval; Undo takes it back', async () => {
    const res = await decide(ids.docusign, { choice: 'CHANGE', seats: 17, note: 'Private note text' });
    expect(res.status).toBe(201);
    expect(res.body.approval.ref).toMatch(/^APR-\d+$/);
    expect(res.body.idea.action).toBe('REDUCE_QUANTITY');
    expect(res.body.item.status).toBe('BEING_APPROVED');
    expect(res.body.item.approval.id).toBe(res.body.approval.id);
    expect(res.body.item.decision.decidedBy.id).toBe(u('FINANCE').id);

    const logs = await AuditLog.find({ merchantId: acme.id, action: 'renewal.decide' });
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs[0]!.meta)).not.toContain('Private note');
    const notes = await withTenant(acme.id, (db) => db.find(Notification, { type: 'renewal.decided' }));
    expect(notes.map((n) => n.userId)).toContain(u('PROCUREMENT').id);
    expect(notes.map((n) => n.userId)).not.toContain(u('FINANCE').id);

    expect((await decide(ids.docusign, { choice: 'RENEW' })).status).toBe(409);
    expect((await undo(ids.docusign, u('FINANCE2'))).status).toBe(403);
    const back = await undo(ids.docusign);
    expect(back.status).toBe(200);
    expect(back.body.item.status).toBe('NEEDS_DECISION');
    const idea = await withTenant(acme.id, (db) => db.findById(Recommendation, res.body.idea.id));
    expect(idea).toBeNull();
  });

  it('Undo is refused after 10 minutes', async () => {
    const res = await decide(ids.docusign, { choice: 'CHANGE', seats: 20 });
    expect(res.status).toBe(201);
    await withTenant(acme.id, (db) =>
      db.updateMany(RenewalDecision, { appId: ids.docusign }, { $set: { decidedAt: new Date(Date.now() - 11 * 60_000) } }),
    );
    expect((await undo(ids.docusign)).status).toBe(409);
  });

  it('Cancel makes a cancel idea and an approval', async () => {
    const res = await decide(ids.miro, { choice: 'CANCEL' });
    expect(res.status).toBe(201);
    expect(res.body.idea.action).toBe('CANCEL');
    expect(res.body.idea.yearlySaving.value).toBe(310_000);
    expect(res.body.item.status).toBe('BEING_APPROVED');
  });

  it('Renew records who decided, even after the notice date', async () => {
    const res = await decide(ids.zoom, { choice: 'RENEW' }, u('ADMIN'));
    expect(res.status).toBe(201);
    expect(res.body.approval).toBeNull();
    expect(res.body.item.status).toBe('RENEWING_AS_IS');
    expect(res.body.item.decision.decidedBy.id).toBe(u('ADMIN').id);
  });

  it('Change without seats needs them when fewer seats are suggested', async () => {
    const res = await decide(ids.later, { choice: 'CHANGE' }); // RENEW suggested: a renegotiation idea
    expect(res.status).toBe(201);
    expect(res.body.idea.action).toBe('REVIEW_RENEWAL');
  });
});

describe('access', () => {
  it('another company\'s renewal is not found here', async () => {
    expect((await ics(ids.nova)).status).toBe(404);
    expect((await decide(ids.nova, { choice: 'RENEW' })).status).toBe(404);
    const all = (await list('?window=all&limit=100')).body.items as Item[];
    expect(all.map((i) => i.id)).not.toContain(ids.nova);
    expect(all.map((i) => i.app)).not.toContain('Nova Only Renewal');
  });

  it('VIEWER reads but cannot decide; APP_OWNER decides only for apps they own', async () => {
    expect((await list('', u('VIEWER'))).status).toBe(200);
    expect((await ics(ids.rise, u('VIEWER'))).status).toBe(200);
    expect((await decide(ids.rise, { choice: 'RENEW' }, u('VIEWER'))).status).toBe(403);
    expect((await decide(ids.rise, { choice: 'RENEW' }, u('APP_OWNER'))).status).toBe(403);
    const own = await decide(ids.salesforce, { choice: 'CHANGE' }, u('APP_OWNER'));
    expect(own.status).toBe(201);
    expect(own.body.idea.action).toBe('REVIEW_RENEWAL');
  });
});

describe('validation', () => {
  it.each([
    ['?window=45'], ['?status=all'], ['?foo=1'], ['?app=not-a-uuid'], ['?limit=0'],
  ])('GET %s is 400', async (q) => {
    expect((await list(q)).status).toBe(400);
  });

  it('bad ids and bodies are 400', async () => {
    expect((await ics('not-a-uuid')).status).toBe(400);
    expect((await decide(ids.rise, { choice: 'MAYBE' })).status).toBe(400);
    expect((await decide(ids.rise, { choice: 'CHANGE', seats: 0 })).status).toBe(400);
    expect((await decide(ids.rise, { choice: 'RENEW', note: 'x'.repeat(501) })).status).toBe(400);
    expect((await decide(ids.rise, { choice: 'RENEW', merchantId: nova.id })).status).toBe(400);
  });

  it('Change without seats when fewer seats are suggested is 400', async () => {
    const fresh = await withTenant(acme.id, async (db) => {
      const v = await db.create(Vendor, { name: 'Another Supplier' });
      await addApp(db, v.id, { key: 'fewer', name: 'Fewer Test', seats: 100, used: 50, cost: 200_000, days: 40 });
      await setSubs(db, { fewer: 30 });
      return ids.fewer;
    });
    const res = await decide(fresh, { choice: 'CHANGE' });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.seats).toBeDefined();
    expect((await decide(fresh, { choice: 'CHANGE', seats: 101 })).status).toBe(422);
  });
});
