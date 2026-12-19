import request from 'supertest';
import * as XLSX from 'xlsx';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { env } from '../config/env';
import { App, AuditLog, Employee, ImportBatch, Integration, IntegrationOauthState, Notification, UsageEvent } from '../models';
import type { Role } from '../models/Membership';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
let admin: Awaited<ReturnType<typeof createUser>>;
let finance: Awaited<ReturnType<typeof createUser>>;
let novaAdmin: Awaited<ReturnType<typeof createUser>>;
const userIds: string[] = [];

const as = (u: Awaited<ReturnType<typeof createUser>>, merchantId: string) => ({ Authorization: bearer(u), 'X-Merchant-Id': merchantId });
const SECRET = 'sk_live_very-secret-key-1234';

/** A one-sheet .xlsx in memory. */
const xlsx = (rows: (string | number)[][]) => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Sheet1');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
};

const upload = (kind: string, who: typeof admin, merchantId: string, file: Buffer, name: string, source?: string) => {
  const req = request(app).post(`/api/imports/${kind}`).set(as(who, merchantId)).attach('file', file, name);
  return source ? req.field('source', source) : req;
};

beforeAll(async () => {
  acme = await createCompany('integ-acme');
  nova = await createCompany('integ-nova');
  const mk = async (merchantId: string, role: Role) => {
    const u = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(u.id);
    return u;
  };
  admin = await mk(acme.id, 'ADMIN');
  finance = await mk(acme.id, 'FINANCE');
  novaAdmin = await mk(nova.id, 'ADMIN');
  await withTenant(acme.id, async (db) => {
    await db.create(App, { name: 'Zoom', annualCost: 100000, seatsPurchased: 1500, seatsUsed: 1500 });
    await db.create(App, { name: 'Free tool', annualCost: 0 });
    const people = Array.from({ length: 1192 }, (_, i) => ({ name: `Person ${i}`, email: `p${i}@acme.test` }));
    for (let i = 0; i < people.length; i += 500) await db.insertMany(Employee, people.slice(i, i + 500));
  });
});

afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('GET /api/integrations', () => {
  it('lists every system by group with the four numbers, for any role', async () => {
    const res = await request(app).get('/api/integrations').set(as(finance, acme.id));
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(13);
    expect(res.body.items.every((i: { status: string }) => i.status === 'OFF')).toBe(true);
    expect(new Set(res.body.items.map((i: { group: string }) => i.group))).toEqual(new Set(['finance', 'procurement', 'employees', 'vendor_apis']));
    expect(res.body.summary).toMatchObject({ connected: 0, needsAttention: 0, vendorApps: { total: 2, withUsage: 0 } });
  });

  it('401 without a token; a company you are not in is 403', async () => {
    expect((await request(app).get('/api/integrations')).status).toBe(401);
    expect((await request(app).get('/api/integrations').set(as(novaAdmin, acme.id))).status).toBe(403);
  });
});

describe('connect, sync, disconnect', () => {
  it('connects with a key, encrypts it, and no GET ever returns it', async () => {
    const res = await request(app).post('/api/integrations/slack/connect').set(as(admin, acme.id)).send({ token: SECRET });
    expect(res.status).toBe(201);
    expect(res.body.integration).toMatchObject({ key: 'slack', status: 'CONNECTED' });
    expect(JSON.stringify(res.body)).not.toContain(SECRET);

    const row = await Integration.findOne({ merchantId: acme.id, key: 'slack' }).select('+credentialsCiphertext');
    expect(row!.credentialsCiphertext).toBeTruthy();
    expect(row!.credentialsCiphertext).not.toContain(SECRET);

    for (const url of ['/api/integrations', '/api/data-checks', '/api/nav/counts']) {
      const got = await request(app).get(url).set(as(admin, acme.id));
      expect(JSON.stringify(got.body)).not.toContain(SECRET);
      expect(JSON.stringify(got.body)).not.toMatch(/ciphertext|authTag|credentials/i);
    }
    expect(await AuditLog.countDocuments({ merchantId: acme.id, action: 'integration.connect' })).toBe(1);
    const list = await request(app).get('/api/integrations').set(as(finance, acme.id));
    expect(list.body.summary.connected).toBe(1);
  });

  it('403 for a role that cannot connect; 400 for an unknown system or a short key', async () => {
    expect((await request(app).post('/api/integrations/zoom/connect').set(as(finance, acme.id)).send({ token: SECRET })).status).toBe(403);
    expect((await request(app).post('/api/integrations/nope/connect').set(as(admin, acme.id)).send({ token: SECRET })).status).toBe(400);
    expect((await request(app).post('/api/integrations/zoom/connect').set(as(admin, acme.id)).send({ token: 'x' })).status).toBe(400);
    expect((await request(app).post('/api/integrations/zoom/connect').set(as(admin, acme.id)).send({ merchantId: nova.id })).status).toBe(400);
  });

  it('RLS: another company sees none of it and cannot sync it', async () => {
    const list = await request(app).get('/api/integrations').set(as(novaAdmin, nova.id));
    expect(list.body.items.every((i: { status: string }) => i.status === 'OFF')).toBe(true);
    const sync = await request(app).post('/api/integrations/slack/sync').set(as(novaAdmin, nova.id));
    expect(sync.status).toBe(422);
    expect(sync.body.error.code).toBe('NOT_CONNECTED');
  });

  it('sync keeps a working connection connected and stamps the time', async () => {
    const res = await request(app).post('/api/integrations/slack/sync').set(as(admin, acme.id));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ key: 'slack', status: 'CONNECTED', ok: true });
    expect(res.body.lastSyncAt).toBeTruthy();
    expect((await request(app).post('/api/integrations/slack/sync').set(as(finance, acme.id))).status).toBe(403);
  });

  it('a failed sync sets NEEDS_ATTENTION and tells the admins', async () => {
    await request(app).post('/api/integrations/zoom/connect').set(as(admin, acme.id)).send({ token: 'expired-token-1234' });
    const res = await request(app).post('/api/integrations/zoom/sync').set(as(admin, acme.id));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ key: 'zoom', status: 'NEEDS_ATTENTION', ok: false });
    expect(res.body.issue).toMatch(/Reconnect/);

    const note = await Notification.findOne({ merchantId: acme.id, userId: admin.id, type: 'integration.needs_attention' });
    expect(note?.title).toBe('Zoom needs attention');
    const counts = await request(app).get('/api/nav/counts').set(as(admin, acme.id));
    expect(counts.body.integrationIssues).toBe(1);
    const list = await request(app).get('/api/integrations').set(as(finance, acme.id));
    expect(list.body.summary.needsAttention).toBe(1);

    // reconnecting with a good key fixes it
    const fixed = await request(app).post('/api/integrations/zoom/connect').set(as(admin, acme.id)).send({ token: SECRET });
    expect(fixed.body.integration.status).toBe('CONNECTED');
  });

  it('disconnect deletes the credentials but keeps what was learnt', async () => {
    await withTenant(acme.id, async (db) => {
      const zoom = await db.findOne(App, { name: 'Zoom' });
      const person = await db.findOne(Employee);
      await db.create(UsageEvent, { appId: zoom!.id, employeeId: person!.id, day: new Date().toISOString().slice(0, 10) });
    });
    const res = await request(app).post('/api/integrations/slack/disconnect').set(as(admin, acme.id));
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('OFF');
    const row = await Integration.findOne({ merchantId: acme.id, key: 'slack' }).select('+credentialsCiphertext');
    expect(row!.credentialsCiphertext).toBeNull();
    expect(await UsageEvent.countDocuments({ merchantId: acme.id })).toBe(1);
    expect((await request(app).post('/api/integrations/slack/disconnect').set(as(admin, acme.id))).status).toBe(422);
    expect((await request(app).post('/api/integrations/zoom/disconnect').set(as(finance, acme.id))).status).toBe(403);
  });

  it('Google and Microsoft: no provider set up here, so the demo connects them straight away', async () => {
    const res = await request(app).post('/api/integrations/google_workspace/connect').set(as(admin, acme.id)).send({});
    expect(res.status).toBe(201);
    expect(res.body.integration.status).toBe('CONNECTED');
  });
});

/** The provider's page sends the browser back to the screen the connect started on, never to a URL from the client. */
describe('OAuth return: Integrations or the onboarding wizard', () => {
  const states: string[] = [];
  const startedFrom = async (returnTo?: 'integrations' | 'onboarding') => {
    const state = `test-state-${states.length}-${Date.now()}`;
    states.push(state);
    await IntegrationOauthState.create({
      _id: state, merchantId: acme.id, userId: admin.id, key: 'google_workspace', verifierSealed: 'x',
      ...(returnTo ? { returnTo } : {}), expiresAt: new Date(Date.now() + 60_000),
    });
    return state;
  };
  const back = (state: string) =>
    request(app).get(`/api/integrations/oauth/google/callback?state=${state}&error=access_denied`);

  afterAll(async () => {
    await IntegrationOauthState.deleteMany({ _id: { $in: states } });
  });

  it('a connect started in onboarding comes back to /onboarding', async () => {
    const res = await back(await startedFrom('onboarding'));
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`${env.WEB_ORIGIN}/onboarding?error=access_denied`);
  });

  it('by default it still comes back to the Integrations screen of that company', async () => {
    const res = await back(await startedFrom());
    expect(res.headers.location).toBe(`${env.WEB_ORIGIN}/m/${acme.slug}/integrations?error=access_denied`);
  });

  it('an unknown state still goes to the company list', async () => {
    const res = await back('no-such-state');
    expect(res.headers.location).toBe(`${env.WEB_ORIGIN}/companies?error=invalid_state`);
  });

  it('connect takes returnTo onboarding, but never a URL', async () => {
    const ok = await request(app).post('/api/integrations/microsoft365/connect').set(as(admin, acme.id))
      .send({ returnTo: 'onboarding' });
    expect(ok.status).toBe(201);
    const bad = await request(app).post('/api/integrations/microsoft365/connect').set(as(admin, acme.id))
      .send({ returnTo: 'https://evil.example' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.returnTo).toBeDefined();
  });
});

describe('imports', () => {
  const rows = (unmatched: number) => [
    ['email', 'app', 'last_used_on'],
    ...Array.from({ length: 1192 }, (_, i) => [`p${i}@acme.test`, 'Zoom', '2026-11-02']),
    ...Array.from({ length: unmatched }, (_, i) => [`ghost${i}@elsewhere.test`, 'Zoom', '2026-11-02']),
  ];
  let importId = '';

  it('an Excel file with 12 unmatched emails previews 1,192 good rows', async () => {
    const res = await upload('licences', admin, acme.id, xlsx(rows(12)), 'usage.xlsx', 'okta');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ rowsRead: 1204, goodRows: 1192, emailsToMatch: 12, columnsMatched: 3, columnsTotal: 3, blocked: null });
    expect(res.body.issues).toHaveLength(12);
    expect(res.body.issues[0]).toMatchObject({ field: 'email', message: 'No person matches this email' });
    importId = res.body.importId;
    expect(await UsageEvent.countDocuments({ merchantId: acme.id })).toBe(1); // nothing is saved by a preview
  });

  it('commit saves the good rows only, once, and marks the system as fed by a file', async () => {
    const res = await request(app).post(`/api/imports/${importId}/commit`).set(as(admin, acme.id)).send({});
    expect(res.status).toBe(200);
    expect(res.body.added).toBe(1192);
    expect(await UsageEvent.countDocuments({ merchantId: acme.id })).toBe(1 + 1192);
    expect(await AuditLog.countDocuments({ merchantId: acme.id, action: 'import.commit' })).toBe(1);

    const again = await request(app).post(`/api/imports/${importId}/commit`).set(as(admin, acme.id)).send({});
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('ALREADY_IMPORTED');
    expect(await UsageEvent.countDocuments({ merchantId: acme.id })).toBe(1 + 1192);

    const okta = await request(app).get('/api/integrations').set(as(finance, acme.id));
    expect(okta.body.items.find((i: { key: string }) => i.key === 'okta')).toMatchObject({ status: 'CSV' });
    expect(okta.body.summary.vendorApps.withUsage).toBe(1);
  });

  it('data checks: People matched warns about the 12 emails, Missing prices about the free tool', async () => {
    const res = await request(app).get('/api/data-checks').set(as(finance, acme.id));
    expect(res.status).toBe(200);
    expect(res.body.checks.map((c: { name: string }) => c.name)).toEqual(['Right company', 'People matched', 'Duplicates', 'Missing prices']);
    const by = (k: string) => res.body.checks.find((c: { key: string }) => c.key === k);
    expect(by('company').state).toBe('PASSED');
    expect(by('people')).toMatchObject({ state: 'WARN', note: '12 emails need a match.' });
    expect(by('duplicates').state).toBe('PASSED');
    expect(by('prices')).toMatchObject({ state: 'WARN', note: '1 app has no price.' });
    expect(res.body.lastImport).toMatchObject({ rows: 1192 });
  });

  it('a file for another company is blocked and nothing is imported', async () => {
    const csv = Buffer.from('company,email,app,last_used_on\nSomebody Else Ltd,p1@acme.test,Zoom,2026-11-03\n');
    const res = await upload('licences', admin, acme.id, csv, 'wrong.csv');
    expect(res.status).toBe(200);
    expect(res.body.goodRows).toBe(0);
    expect(res.body.blocked.code).toBe('WRONG_COMPANY');
    const commit = await request(app).post(`/api/imports/${res.body.importId}/commit`).set(as(admin, acme.id)).send({});
    expect(commit.status).toBe(422);
    const checks = await request(app).get('/api/data-checks').set(as(finance, acme.id));
    expect(checks.body.checks.find((c: { key: string }) => c.key === 'company').state).toBe('WARN');
  });

  it('people: adds new employees, updates existing ones, and finds duplicates and bad rows', async () => {
    const csv = Buffer.from(
      'email,name,team,status,left_on\n' +
        'new.one@acme.test,New One,Finance,Active,\n' +
        'p1@acme.test,Person One Renamed,Sales,Left,2026-10-31\n' +
        'new.one@acme.test,Dup,Finance,Active,\n' +
        'not-an-email,Bad,Finance,Active,\n',
    );
    const res = await upload('people', admin, acme.id, csv, 'people.csv');
    expect(res.body).toMatchObject({ rowsRead: 4, goodRows: 2, duplicates: 1, emailsToMatch: 0 });
    const done = await request(app).post(`/api/imports/${res.body.importId}/commit`).set(as(admin, acme.id)).send({});
    expect(done.body.added).toBe(2);
    await withTenant(acme.id, async (db) => {
      const p1 = await db.findOne(Employee, { email: 'p1@acme.test' });
      expect(p1).toMatchObject({ name: 'Person One Renamed', status: 'INACTIVE' });
      expect(await db.count(Employee, { email: 'new.one@acme.test' })).toBe(1);
    });
  });

  it('an email written with dots or a +tag still finds the person', async () => {
    const csv = Buffer.from('email,app,last_used_on\np.2+work@acme.test,Zoom,2026-11-05\n');
    const res = await upload('licences', admin, acme.id, csv, 'alias.csv');
    expect(res.body).toMatchObject({ goodRows: 1, emailsToMatch: 0 });
  });

  it('invoices need a known app; subscriptions go through the same pipeline', async () => {
    const inv = await upload('invoices', admin, acme.id, Buffer.from('invoice_number,app,paid_on,amount_inr\nINV-1,Zoom,2026-10-15,12000\nINV-2,Nope,2026-10-15,5\n'), 'inv.csv');
    expect(inv.body).toMatchObject({ rowsRead: 2, goodRows: 1 });
    expect(inv.body.issues[0].message).toMatch(/not one of your apps/);

    const subs = await upload('subscriptions', admin, acme.id, Buffer.from('app,seats,price_inr,renewal_date\nFigma,50,480000,2027-01-15\n'), 'subs.csv');
    expect(subs.body).toMatchObject({ rowsRead: 1, goodRows: 1, rowCount: 1, readyCount: 1 });
    expect(subs.body.rows).toHaveLength(1); // the setup wizard's per-row list
    const done = await request(app).post(`/api/imports/${subs.body.importId}/commit`).set(as(admin, acme.id)).send({ skipRows: [] });
    expect(done.body.added).toBe(1);
    expect(await App.countDocuments({ merchantId: acme.id, name: 'Figma' })).toBe(1);
  });

  it('403 wrong role; 400 no file or unknown kind; 422 wrong file type; a batch is invisible to another company', async () => {
    expect((await upload('licences', finance, acme.id, xlsx(rows(0)), 'u.xlsx')).status).toBe(403);
    expect((await request(app).post('/api/imports/licences').set(as(admin, acme.id))).status).toBe(400);
    expect((await upload('everything', admin, acme.id, xlsx(rows(0)), 'u.xlsx')).status).toBe(400);
    const pdf = await upload('licences', admin, acme.id, Buffer.from('%PDF'), 'u.pdf');
    expect(pdf.status).toBe(422);
    expect(pdf.body.error.code).toBe('UNSUPPORTED_FILE');
    const fresh = await upload('licences', admin, acme.id, Buffer.from('email,app,last_used_on\np3@acme.test,Zoom,2026-11-05\n'), 'one.csv');
    const stolen = await request(app).post(`/api/imports/${fresh.body.importId}/commit`).set(as(novaAdmin, nova.id)).send({});
    expect(stolen.status).toBe(404);
    expect(await ImportBatch.countDocuments({ merchantId: nova.id })).toBe(0);
  });

  it('refuses more than 20,000 rows', async () => {
    const big = [['email', 'app', 'last_used_on'], ...Array.from({ length: 20_001 }, (_, i) => [`x${i}@acme.test`, 'Zoom', '2026-11-05'])];
    const res = await upload('licences', admin, acme.id, xlsx(big), 'big.xlsx');
    expect(res.status).toBe(400);
  });
});
