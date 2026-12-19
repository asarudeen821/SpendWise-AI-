import request from 'supertest';
import app from '../app';
import { outbox } from '../lib/mailer';
import { withTenant } from '../lib/tenant';
import {
  App, Approval, ApprovalChainStep, AuditLog, ImportBatch, Integration, Invite, Merchant, Saving,
} from '../models';
import type { Role } from '../models/Membership';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
let admin: Awaited<ReturnType<typeof createUser>>;
let finance: Awaited<ReturnType<typeof createUser>>;
let novaAdmin: Awaited<ReturnType<typeof createUser>>;
const userIds: string[] = [];

const as = (u: Awaited<ReturnType<typeof createUser>>, merchantId: string) => ({ Authorization: bearer(u), 'X-Merchant-Id': merchantId });
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

beforeAll(async () => {
  acme = await createCompany('acme');
  nova = await createCompany('nova');
  const mk = async (merchantId: string, role: Role) => {
    const u = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(u.id);
    return u;
  };
  admin = await mk(acme.id, 'ADMIN');
  finance = await mk(acme.id, 'FINANCE');
  novaAdmin = await mk(nova.id, 'ADMIN');
});

afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('PATCH /api/merchant (step 1)', () => {
  it('saves company details and progress; GET returns them so a refresh resumes', async () => {
    const res = await request(app).patch('/api/merchant').set(as(admin, acme.id))
      .send({ name: 'Acme Corp', industry: 'Software', employeeCount: 4210, fyStartMonth: 4, currency: 'INR', onboardingStep: 2 });
    expect(res.status).toBe(200);
    const got = await request(app).get('/api/merchant').set(as(finance, acme.id));
    expect(got.status).toBe(200);
    expect(got.body).toMatchObject({
      name: 'Acme Corp', industry: 'Software', employeeCount: 4210, fyStartMonth: 4, currency: 'INR',
      onboarding: { step: 2, completed: false },
    });
  });

  it('403 for a role that cannot edit; 401 without a token', async () => {
    expect((await request(app).patch('/api/merchant').set(as(finance, acme.id)).send({ name: 'Hacked' })).status).toBe(403);
    expect((await request(app).patch('/api/merchant').send({ name: 'x' })).status).toBe(401);
    expect((await Merchant.findById(acme.id))!.name).not.toBe('Hacked');
  });

  it('RLS/isolation: only the header company changes, a merchantId in the body is rejected', async () => {
    const before = (await Merchant.findById(nova.id))!.name;
    const bad = await request(app).patch('/api/merchant').set(as(admin, acme.id)).send({ merchantId: nova.id, name: 'Nope Corp' });
    expect(bad.status).toBe(400);
    expect((await request(app).patch('/api/merchant').set(as(admin, nova.id)).send({ name: 'X Co' })).status).toBe(403);
    expect((await Merchant.findById(nova.id))!.name).toBe(before);
  });

  it('400 on invalid values', async () => {
    const res = await request(app).patch('/api/merchant').set(as(admin, acme.id))
      .send({ employeeCount: 0, fyStartMonth: 13, currency: 'XXX', name: 'A' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(['employeeCount', 'fyStartMonth', 'currency', 'name']));
    expect((await request(app).patch('/api/merchant').set(as(admin, acme.id)).send({})).status).toBe(400);
  });

  it('uploads a logo (images only) and completes onboarding', async () => {
    const ok = await request(app).post('/api/merchant/logo').set(as(admin, acme.id)).send({ dataUrl: PNG });
    expect(ok.status).toBe(200);
    expect(ok.body.logoUrl).toBe(PNG);
    const svg = await request(app).post('/api/merchant/logo').set(as(admin, acme.id)).send({ dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' });
    expect(svg.status).toBe(400);
    expect((await request(app).post('/api/merchant/logo').set(as(finance, acme.id)).send({ dataUrl: PNG })).status).toBe(403);
    const done = await request(app).post('/api/merchant/onboarding/complete').set(as(admin, acme.id));
    expect(done.body.onboarding.completed).toBe(true);
  });
});

describe('spreadsheet import (step 2)', () => {
  const csv = 'App Name,Vendor,Annual cost,Seats,Seats used,Renewal date,Mystery\nSlack,Slack Tech,"1,200,000",100,80,2027-03-31,x\nFigma,Figma Inc,480000,20,10,,y\n';
  const post = (path: string, u: typeof admin, id: string, body: object) => request(app).post(path).set(as(u, id)).send(body);

  it('downloads the template', async () => {
    const res = await request(app).get('/api/imports/template').set(as(admin, acme.id));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text.split('\n')[0]).toContain('annual_cost');
  });

  it('previews matched columns and data checks without writing', async () => {
    const res = await post('/api/imports/preview', admin, acme.id, { csv: csv + 'Bad,V,abc,5,9,31-12-2027,z\n,V,1,1,1,,\n' });
    expect(res.status).toBe(200);
    expect(res.body.columns.find((c: { header: string }) => c.header === 'App Name').matchedTo).toBe('app');
    expect(res.body.unmatchedColumns).toEqual(['Mystery']);
    expect(res.body.totalRows).toBe(4);
    expect(res.body.validRows).toBe(2);
    expect(res.body.errors.map((e: { row: number }) => e.row)).toEqual(expect.arrayContaining([4, 5]));
    expect(await App.countDocuments({ merchantId: acme.id })).toBe(0);
  });

  it('imports valid rows; refuses files with errors unless invalid rows are skipped', async () => {
    const dirty = csv + 'Bad,V,abc,5,9,,\n';
    const refused = await post('/api/imports/apps', admin, acme.id, { csv: dirty });
    expect(refused.status).toBe(422);
    expect(refused.body.error.code).toBe('IMPORT_HAS_ERRORS');
    const ok = await post('/api/imports/apps', admin, acme.id, { csv: dirty, skipInvalid: true });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ appsCreated: 2, appsUpdated: 0, vendorsCreated: 2, rowsSkipped: 1 });
    const again = await post('/api/imports/apps', admin, acme.id, { csv });
    expect(again.body).toMatchObject({ appsCreated: 0, appsUpdated: 2 });
  });

  it('403 wrong role, 400 empty/bad file, other company unaffected', async () => {
    expect((await post('/api/imports/apps', finance, acme.id, { csv })).status).toBe(403);
    expect((await post('/api/imports/preview', admin, acme.id, { csv: 'only,headers\n' })).status).toBe(400);
    expect((await post('/api/imports/preview', admin, acme.id, { csv: 'x,y\n1,2\n' })).status).toBe(400);
    expect(await App.countDocuments({ merchantId: nova.id })).toBe(0);
  });
});

describe('invites (step 3)', () => {
  it('invites people, emails a link, stores only a token hash, and re-sends instead of duplicating', async () => {
    const res = await request(app).post('/api/invites').set(as(admin, acme.id))
      .send({ invites: [{ email: 'New.Person@Example.com', role: 'FINANCE' }, { email: 'buyer@example.com', role: 'PROCUREMENT' }] });
    expect(res.status).toBe(201);
    expect(res.body.results.map((r: { status: string }) => r.status)).toEqual(['INVITED', 'INVITED']);
    const mail = outbox.find((m) => m.to === 'new.person@example.com')!;
    const token = /\/invite\/([\w-]+)/.exec(mail.text)![1];
    const row = await Invite.findOne({ email: 'new.person@example.com' }).select('+tokenHash');
    expect(row!.tokenHash).not.toContain(token);
    expect(JSON.stringify(res.body)).not.toContain(token);

    const again = await request(app).post('/api/invites').set(as(admin, acme.id)).send({ invites: [{ email: 'buyer@example.com', role: 'APP_OWNER' }] });
    expect(again.body.results[0].status).toBe('RESENT');
    expect(await Invite.countDocuments({ merchantId: acme.id, email: 'buyer@example.com' })).toBe(1);
  });

  it('reports people who are already members', async () => {
    const member = await createUser({ memberships: [{ merchantId: acme.id, role: 'VIEWER' }] });
    userIds.push(member.id);
    const res = await request(app).post('/api/invites').set(as(admin, acme.id)).send({ invites: [{ email: member.email, role: 'FINANCE' }] });
    expect(res.body.results[0]).toMatchObject({ status: 'ALREADY_MEMBER', inviteId: null });
  });

  it('403 wrong role; 400 bad email/role/duplicates; lists only this company', async () => {
    const body = { invites: [{ email: 'a@example.com', role: 'FINANCE' }] };
    expect((await request(app).post('/api/invites').set(as(finance, acme.id)).send(body)).status).toBe(403);
    expect((await request(app).post('/api/invites').set(as(admin, acme.id)).send({ invites: [{ email: 'nope', role: 'OWNER' }] })).status).toBe(400);
    expect((await request(app).post('/api/invites').set(as(admin, acme.id)).send({ invites: [] })).status).toBe(400);
    const dup = { invites: [{ email: 'a@example.com', role: 'FINANCE' }, { email: 'A@example.com', role: 'APP_OWNER' }] };
    expect((await request(app).post('/api/invites').set(as(admin, acme.id)).send(dup)).status).toBe(400);
    const list = await request(app).get('/api/invites').set(as(novaAdmin, nova.id));
    expect(list.body.items).toEqual([]);
  });
});

describe('sample data + results (step 4)', () => {
  it('loads sample data fast, then summary and top 3 ideas reflect it', async () => {
    const t = Date.now();
    const res = await request(app).post('/api/seed/sample').set(as(novaAdmin, nova.id));
    expect(res.status).toBe(201);
    expect(Date.now() - t).toBeLessThan(10_000);
    expect(res.body.apps).toBeGreaterThan(0);

    const sum = await request(app).get('/api/dashboard/summary').set(as(novaAdmin, nova.id));
    expect(sum.status).toBe(200);
    expect(sum.body.five[0].answer).toContain(`${res.body.apps} apps`);
    expect(sum.body.savingsStages.identified.amount).toBe(res.body.savingsFound);

    const top = await request(app).get('/api/recommendations?limit=3').set(as(novaAdmin, nova.id));
    expect(top.body.items.length).toBeGreaterThan(0); // the rule engine ran after the sample data
    expect(top.body.items.length).toBeLessThanOrEqual(3);
    const amounts = top.body.items.map((i: { yearlySaving: number }) => i.yearlySaving);
    expect(amounts).toEqual([...amounts].sort((a: number, b: number) => b - a));
    expect(top.body.total.count).toBeGreaterThanOrEqual(top.body.items.length);
  });

  it('409 when the company already has apps; other company sees none of it', async () => {
    expect((await request(app).post('/api/seed/sample').set(as(novaAdmin, nova.id))).status).toBe(409);
    const other = await request(app).get('/api/recommendations?limit=3').set(as(admin, acme.id));
    expect(other.body.items.every((i: { id: string }) => i.id)).toBe(true);
    expect(await Saving.countDocuments({ merchantId: acme.id })).toBe(0);
  });

  it('403 wrong role for sample data; 400 bad limit; any role can read results', async () => {
    expect((await request(app).post('/api/seed/sample').set(as(finance, acme.id))).status).toBe(403);
    expect((await request(app).get('/api/recommendations?limit=0').set(as(finance, acme.id))).status).toBe(400);
    expect((await request(app).get('/api/dashboard/summary').set(as(finance, acme.id))).status).toBe(200);
  });
});

// ---------------------------------------------------------------- Getting started checklist + Skip for now
describe('GET /api/onboarding checklist and POST /api/onboarding/skip', () => {
  // Fresh companies, so the checklist starts empty whatever the tests above did
  let one: Awaited<ReturnType<typeof createCompany>>;
  let two: Awaited<ReturnType<typeof createCompany>>;
  let oneAdmin: Awaited<ReturnType<typeof createUser>>;
  let oneFinance: Awaited<ReturnType<typeof createUser>>;
  let oneViewer: Awaited<ReturnType<typeof createUser>>;
  let twoAdmin: Awaited<ReturnType<typeof createUser>>;

  type Item = { key: string; label: string; done: boolean; href: string };
  const progress = async (u: Awaited<ReturnType<typeof createUser>>, merchantId: string) => {
    const res = await request(app).get('/api/onboarding').set(as(u, merchantId));
    expect(res.status).toBe(200);
    return res.body as {
      currentStep: number; completed: number[]; finishedAt: string | null;
      dataSource: string | null; invitesSent: number; checklist: Item[];
    };
  };
  const doneMap = (items: Item[]) => Object.fromEntries(items.map((i) => [i.key, i.done]));

  beforeAll(async () => {
    one = await createCompany('setup-one');
    two = await createCompany('setup-two');
    const mk = async (merchantId: string, role: Role) => {
      const u = await createUser({ memberships: [{ merchantId, role }] });
      userIds.push(u.id);
      return u;
    };
    oneAdmin = await mk(one.id, 'ADMIN');
    oneFinance = await mk(one.id, 'FINANCE');
    oneViewer = await mk(one.id, 'VIEWER');
    twoAdmin = await mk(two.id, 'ADMIN');
  });

  afterAll(async () => {
    await cleanup([one.id, two.id], []);
  });

  it('a new company has every item to do, in order, with a page to go to', async () => {
    const p = await progress(oneAdmin, one.id);
    expect(p).toMatchObject({ currentStep: 1, completed: [], finishedAt: null, dataSource: null, invitesSent: 0 });
    expect(p.checklist).toEqual([
      { key: 'company', label: 'Add your company details', done: false, href: 'settings' },
      { key: 'data', label: 'Bring in your software data', done: false, href: 'integrations' },
      { key: 'team', label: 'Invite your team', done: false, href: 'people' },
      { key: 'approvers', label: 'Set who approves changes', done: false, href: 'settings?tab=approvals' },
      { key: 'first-idea', label: 'Send your first savings idea', done: false, href: 'savings-ideas' },
    ]);
  });

  it('items flip as the company adds a logo, data, invites, an approval chain and an approval', async () => {
    expect((await request(app).post('/api/merchant/logo').set(as(oneAdmin, one.id)).send({ dataUrl: PNG })).status).toBe(200);
    expect(doneMap((await progress(oneAdmin, one.id)).checklist)).toMatchObject({ company: true, data: false });

    // Sample data -> SAMPLE; a finished spreadsheet import -> IMPORT; a live connection -> INTEGRATION
    expect((await request(app).post('/api/seed/sample').set(as(oneAdmin, one.id))).status).toBe(201);
    let p = await progress(oneAdmin, one.id);
    expect(p.dataSource).toBe('SAMPLE');
    expect(doneMap(p.checklist).data).toBe(true);

    await withTenant(one.id, (db) => db.create(ImportBatch, { kind: 'subscriptions', fileName: 'subscriptions.csv', status: 'PREVIEW' }));
    expect((await progress(oneAdmin, one.id)).dataSource).toBe('SAMPLE'); // a preview is not an import
    await withTenant(one.id, (db) => db.create(ImportBatch, { kind: 'subscriptions', fileName: 'subscriptions.csv', status: 'COMMITTED' }));
    expect((await progress(oneAdmin, one.id)).dataSource).toBe('IMPORT');
    await withTenant(one.id, (db) => db.create(Integration, { key: 'keka', status: 'NEEDS_ATTENTION' }));
    expect((await progress(oneAdmin, one.id)).dataSource).toBe('IMPORT'); // not connected yet
    await withTenant(one.id, (db) => db.create(Integration, { key: 'zoho_books', status: 'CONNECTED' }));
    expect((await progress(oneAdmin, one.id)).dataSource).toBe('INTEGRATION');

    const inv = await request(app).post('/api/invites').set(as(oneAdmin, one.id))
      .send({ invites: [{ email: 'setup.finance@example.com', role: 'FINANCE' }, { email: 'setup.buyer@example.com', role: 'PROCUREMENT' }] });
    expect(inv.status).toBe(201);
    p = await progress(oneAdmin, one.id);
    expect(p.invitesSent).toBe(2);
    expect(doneMap(p.checklist)).toMatchObject({ team: true, approvers: false, 'first-idea': false });

    await withTenant(one.id, (db) => db.create(ApprovalChainStep, { step: 'FINANCE', enabled: true }));
    expect(doneMap((await progress(oneAdmin, one.id)).checklist).approvers).toBe(true);

    await withTenant(one.id, (db) => db.create(Approval, { title: 'Reclaim idle Zoom seats', amount: 120_000 }));
    p = await progress(oneFinance, one.id); // any role can read it
    expect(p.checklist.every((i) => i.done)).toBe(true);
  });

  it('revoked invites do not count; PATCH and complete return the same shape', async () => {
    await withTenant(two.id, (db) => db.create(Invite, {
      email: 'gone@example.com', role: 'VIEWER', status: 'REVOKED', tokenHash: 'x'.repeat(64), expiresAt: new Date(Date.now() + 86_400_000),
    }));
    expect((await progress(twoAdmin, two.id)).invitesSent).toBe(0);

    const saved = await request(app).patch('/api/onboarding').set(as(twoAdmin, two.id)).send({ currentStep: 2, completed: [1] });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ currentStep: 2, completed: [1], dataSource: null, invitesSent: 0 });
    expect(saved.body.checklist).toHaveLength(5);
  });

  it('RLS: another company\'s apps, invites, approvals and connections never count', async () => {
    // Company one has everything; company two has none of it
    const p = await progress(twoAdmin, two.id);
    expect(p.dataSource).toBeNull();
    expect(doneMap(p.checklist)).toEqual({ company: false, data: false, team: false, approvers: false, 'first-idea': false });
    // A person from company two cannot read company one's progress at all
    expect((await request(app).get('/api/onboarding').set(as(twoAdmin, one.id))).status).toBe(403);
  });

  it('skip finishes setup where it is, audits once, and keeps the first finish time', async () => {
    const res = await request(app).post('/api/onboarding/skip').set(as(twoAdmin, two.id));
    expect(res.status).toBe(200);
    expect(res.body.finishedAt).toEqual(expect.any(String));
    expect(res.body).toMatchObject({ currentStep: 2, completed: [1] }); // skipping does not mark steps done
    expect(res.body.checklist.filter((i: Item) => !i.done)).toHaveLength(5);
    expect((await Merchant.findById(two.id))!.onboardingCompletedAt).not.toBeNull();

    const logs = await withTenant(two.id, (db) => db.find(AuditLog, { action: 'merchant.onboarding_skipped' }));
    expect(logs).toHaveLength(1);
    expect(logs[0].meta).toEqual({ step: 2, stepsLeft: 5 }); // ids and counts only

    const again = await request(app).post('/api/onboarding/skip').set(as(twoAdmin, two.id));
    expect(again.status).toBe(200);
    expect(again.body.finishedAt).toBe(res.body.finishedAt);
    expect(await withTenant(two.id, (db) => db.count(AuditLog, { action: 'merchant.onboarding_skipped' }))).toBe(1);

    expect((await progress(twoAdmin, two.id)).finishedAt).toBe(res.body.finishedAt);
  });

  it('skip: 403 for roles that cannot change setup, 401 without a token, 400 with a body', async () => {
    expect((await request(app).post('/api/onboarding/skip').set(as(oneFinance, one.id))).status).toBe(403);
    expect((await request(app).post('/api/onboarding/skip').set(as(oneViewer, one.id))).status).toBe(403);
    expect((await request(app).post('/api/onboarding/skip').set({ 'X-Merchant-Id': one.id })).status).toBe(401);
    const bad = await request(app).post('/api/onboarding/skip').set(as(oneAdmin, one.id)).send({ merchantId: two.id });
    expect(bad.status).toBe(400);
    expect((await Merchant.findById(one.id))!.onboardingCompletedAt).toBeNull();
  });

  it('skip only finishes the company in the header, never another one', async () => {
    expect((await request(app).post('/api/onboarding/skip').set(as(twoAdmin, one.id))).status).toBe(403);
    expect((await Merchant.findById(one.id))!.onboardingCompletedAt).toBeNull();
  });
});
