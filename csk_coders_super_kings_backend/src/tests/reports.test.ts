import request from 'supertest';
import app from '../app';
import { nextRun, describeCron, cronProblem } from '../lib/cron';
import { outbox } from '../lib/mailer';
import { findBrowser } from '../lib/reportPdf';
import { withTenant } from '../lib/tenant';
import { AlertDigestItem, Anomaly, App, AuditLog, Notification, ScheduledReport, VendorInvoice } from '../models';
import type { Role } from '../models/Membership';
import { ACME_SHADOW, seedApplications } from '../seeds/applications';
import { acmeSpec, seedCompany } from '../seeds/company';
import { seedReports } from '../seeds/reports';
import { sendDigests } from '../services/reports/alerts';
import { istDate } from '../services/reports/snapshots';
import { anomaliesAndAlerts, scheduledReports, snapshotMetrics } from '../worker/jobs/reports';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
type Company = Awaited<ReturnType<typeof createCompany>>;
let acme: Company;
let nova: Company;
const u = {} as Record<'admin' | 'owner' | 'finance' | 'procurement' | 'appOwner' | 'viewer' | 'novaAdmin', User>;
const userIds: string[] = [];
const now = Date.now();
const DAY = 86_400_000;
const pilotStart = istDate(new Date(now - 95 * DAY));
const today = istDate(new Date(now));

const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const get = (user: User, path: string, merchantId = acme.id) => request(app).get(`/api${path}`).set(as(user, merchantId));
const send = (method: 'post' | 'patch' | 'put', user: User, path: string, body: object = {}, merchantId = acme.id) =>
  request(app)[method](`/api${path}`).set(as(user, merchantId)).send(body);

const anomalies = async (user = u.admin, merchantId = acme.id) =>
  (await get(user, '/reports/anomalies?limit=100', merchantId)).body.items as {
    id: string; type: string; app: { name: string }; change: string; noticed: string; status: string;
  }[];
const alertsOf = (userId: string, type: string) =>
  withTenant(acme.id, (db) => db.find(Notification, { userId, type }));
const audits = (action: string) => withTenant(acme.id, (db) => db.find(AuditLog, { action }));

/** A bill far above the usual amount for one app (a new SPEND_ANOMALY). */
async function spike(appName: string) {
  return withTenant(acme.id, async (db) => {
    const a = await db.findOne(App, { name: appName });
    const month = new Date(now);
    return db.create(VendorInvoice, {
      appId: a!.id, vendorId: a!.vendorId, periodStart: new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1)).toISOString().slice(0, 10),
      billedOn: today, amount: Math.round((a!.annualCost / 12) * 2),
    });
  });
}

beforeAll(async () => {
  acme = await createCompany('rep-acme');
  nova = await createCompany('rep-nova');
  const mk = async (merchantId: string, role: Role) => {
    const x = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(x.id);
    return x;
  };
  u.admin = await mk(acme.id, 'ADMIN');
  u.owner = await mk(acme.id, 'OWNER');
  u.finance = await mk(acme.id, 'FINANCE');
  u.procurement = await mk(acme.id, 'PROCUREMENT');
  u.appOwner = await mk(acme.id, 'APP_OWNER');
  u.viewer = await mk(acme.id, 'VIEWER');
  u.novaAdmin = await mk(nova.id, 'ADMIN');

  await withTenant(acme.id, (db) => seedCompany(db, acmeSpec(), now));
  await withTenant(acme.id, (db) => seedApplications(db, { slug: 'acme', now, shadow: ACME_SHADOW }));
  await seedReports(acme.id, { now });
  await withTenant(nova.id, (db) =>
    seedCompany(db, { slug: 'nova', people: 40, apps: 6, vendors: 3, seats: 60, usedPct: 0.8, spend: 900_000, savings: [] }, now));
  await seedReports(nova.id, { demo: false, now });
}, 180_000);

afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('auth + tenant gate', () => {
  it('401 without sign-in, 400 without a company, 403 for another company', async () => {
    for (const path of ['/reports/pilot', '/reports/pilot.pdf', '/reports/anomalies', '/reports/scheduled', '/alerts', '/alerts/preference']) {
      expect((await request(app).get(`/api${path}`).set('X-Merchant-Id', acme.id)).status).toBe(401);
      expect((await request(app).get(`/api${path}`).set('Authorization', bearer(u.admin))).status).toBe(400);
      expect((await get(u.novaAdmin, path, acme.id)).status).toBe(403);
    }
  });
});

describe('GET /api/reports/pilot', () => {
  const url = `/reports/pilot?teams=design,sales,it&before=${pilotStart}&after=${today}`;

  it('5 before / after measures for the pilot teams, from saved history, and the savings summary', async () => {
    const res = await get(u.viewer, url);
    expect(res.status).toBe(200);
    expect(res.body.title).toBe('Pilot results: Design, Sales and IT');
    expect(res.body.teams.map((t: { name: string }) => t.name)).toEqual(['Design', 'Sales', 'IT']);
    expect(res.body.beforeDate).toBe(pilotStart);
    expect(res.body.afterDate).toBe(today);
    expect(res.body.metrics.map((m: { key: string }) => m.key)).toEqual(
      ['yearlySpend', 'seatsInUse', 'unusedSeats', 'renewalsInTime', 'newSeatsBought'],
    );
    const spend = res.body.metrics[0];
    expect(spend.after).toBeLessThan(spend.before); // the pilot lowered spend
    expect(spend.improved).toBe(true);
    expect(spend.beforeFormatted).toMatch(/^₹/);
    expect(res.body.metrics[1].changeFormatted).toMatch(/pts$/);
    for (const k of ['spend', 'found', 'applied', 'realised']) {
      expect(res.body.summary[k]).toEqual({ value: expect.any(Number), formatted: expect.stringMatching(/₹/) });
    }
  });

  it('"after" in the past also comes from history; the nightly job adds today', async () => {
    const res = await get(u.admin, `/reports/pilot?teams=Sales&before=${pilotStart}&after=${istDate(new Date(now - 14 * DAY))}`);
    expect(res.status).toBe(200);
    expect(res.body.live).toBe(false);
    const job = await snapshotMetrics(new Date(now), [acme.id]);
    expect(job).toMatchObject({ companies: 1, failed: 0 });
  });

  it('validation: bad dates, unknown teams, before after after', async () => {
    expect((await get(u.admin, '/reports/pilot?before=2026-13-01')).body.error.fields).toHaveProperty('before');
    const team = await get(u.admin, '/reports/pilot?teams=design,astronauts');
    expect(team.status).toBe(400);
    expect(team.body.error.fields.teams).toMatch(/astronauts/);
    expect((await get(u.admin, `/reports/pilot?before=${today}&after=${pilotStart}`)).status).toBe(400);
  });

  it('another company sees only its own history: Nova has no "before" yet, and no Design team', async () => {
    const res = await get(u.novaAdmin, `/reports/pilot?before=${pilotStart}`, nova.id);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('NO_HISTORY');
    expect((await get(u.novaAdmin, '/reports/pilot?teams=design', nova.id)).status).toBe(400);
  });

  it('.pdf renders the same report', async () => {
    const res = await get(u.viewer, `/reports/pilot.pdf?teams=design,sales,it&before=${pilotStart}`).buffer(true);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/spendwise-pilot-results\.pdf/);
    expect(Buffer.from(res.body).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await get(u.admin, '/reports/pilot.pdf?teams=nobody')).status).toBe(400);
    // Another company's PDF is made from its own history only
    expect((await get(u.novaAdmin, `/reports/pilot.pdf?before=${pilotStart}`, nova.id)).status).toBe(422);
  });

  // Launches the Chrome / Edge on this machine; skipped where there is none
  (findBrowser() ? it : it.skip)('.pdf is rendered by Puppeteer when a browser is available', async () => {
    process.env.REPORT_PDF_ENGINE = 'puppeteer';
    try {
      const res = await get(u.viewer, `/reports/pilot.pdf?teams=design,sales,it&before=${pilotStart}`).buffer(true);
      expect(res.status).toBe(200);
      expect(res.headers['x-pdf-engine']).toBe('puppeteer');
      expect(Buffer.from(res.body).subarray(0, 5).toString()).toBe('%PDF-');
    } finally {
      delete process.env.REPORT_PDF_ENGINE;
    }
  }, 60_000);
});

describe('GET /api/reports/anomalies (the rules on the seed)', () => {
  it('finds Salesforce +9%, Adobe +38%, Microsoft 40 extra seats and Notion card spend', async () => {
    const items = await anomalies();
    const find = (type: string, name: RegExp) => items.find((a) => a.type === type && name.test(a.app.name));
    expect(find('PRICE_TREND', /Salesforce Sales Cloud/)).toMatchObject({ change: '+9%', status: 'OPEN' });
    expect(find('SPEND_ANOMALY', /Adobe Creative Cloud for teams/)).toMatchObject({ change: '+38%' });
    expect(find('CONTRACT_MISMATCH', /Microsoft 365 E3/)).toMatchObject({ change: '+40 seats' });
    expect(find('CONTRACT_MISMATCH', /Microsoft 365 E3/)!.noticed).toMatch(/1,690 seats; the contract has 1,650/);
    expect(find('SHADOW_SPEND', /Notion/)!.change).toMatch(/on cards/);
    // A normal bill (Salesforce, at its usual amount and seats) is not flagged
    expect(items.filter((a) => a.type !== 'PRICE_TREND' && /Salesforce/.test(a.app.name))).toEqual([]);
    // Found by the rules, not a person: audited with no actor
    const detected = await audits('anomaly.detect');
    expect(detected.length).toBe(items.length);
    expect(detected.every((a) => a.actorId === null)).toBe(true);
  });

  it('running the rules again adds nothing twice', async () => {
    const first = (await anomalies()).length;
    expect((await anomalies()).length).toBe(first);
    const count = await withTenant(acme.id, (db) => db.count(Anomaly, {}));
    expect(count).toBe(first);
  });

  it('filters and validates the query', async () => {
    const res = await get(u.admin, '/reports/anomalies?type=PRICE_TREND');
    expect(res.status).toBe(200);
    expect(res.body.items.every((a: { type: string }) => a.type === 'PRICE_TREND')).toBe(true);
    expect(res.body.counts.open).toBeGreaterThan(0);
    expect((await get(u.admin, '/reports/anomalies?type=NOPE')).status).toBe(400);
    expect((await get(u.admin, '/reports/anomalies?limit=500')).status).toBe(400);
  });

  it("another company never sees Acme's findings (RLS)", async () => {
    const items = await anomalies(u.novaAdmin, nova.id);
    expect(items.some((a) => /Salesforce|Adobe|Microsoft|Notion/.test(a.app.name))).toBe(false);
  });
});

describe('PATCH /api/reports/anomalies/:id', () => {
  it('finance marks as checked (audited), and can open it again', async () => {
    const target = (await anomalies()).find((a) => a.type === 'PRICE_TREND')!;
    const res = await send('patch', u.finance, `/reports/anomalies/${target.id}`, { checked: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'CHECKED', checkedBy: { id: u.finance.id } });
    expect(res.body.checkedAt).toEqual(expect.any(String));
    expect((await audits('anomaly.check')).some((a) => a.entityId === target.id)).toBe(true);
    // Saying it twice changes nothing
    expect((await send('patch', u.finance, `/reports/anomalies/${target.id}`, { checked: true })).body.status).toBe('CHECKED');
    const back = await send('patch', u.procurement, `/reports/anomalies/${target.id}`, { checked: false });
    expect(back.body).toMatchObject({ status: 'OPEN', checkedBy: null });
    // The web app's body works too
    expect((await send('patch', u.admin, `/reports/anomalies/${target.id}`, { status: 'CHECKED' })).body.status).toBe('CHECKED');
  });

  it('403 for roles that do not look after spending; 400 for a bad body or id; 404 across companies', async () => {
    const target = (await anomalies())[0];
    expect((await send('patch', u.viewer, `/reports/anomalies/${target.id}`, { checked: true })).status).toBe(403);
    expect((await send('patch', u.appOwner, `/reports/anomalies/${target.id}`, { checked: true })).status).toBe(403);
    expect((await send('patch', u.admin, `/reports/anomalies/${target.id}`, { checked: 'yes' })).status).toBe(400);
    expect((await send('patch', u.admin, `/reports/anomalies/${target.id}`, { checked: true, extra: 1 })).status).toBe(400);
    expect((await send('patch', u.admin, '/reports/anomalies/not-a-uuid', { checked: true })).status).toBe(400);
    expect((await send('patch', u.novaAdmin, `/reports/anomalies/${target.id}`, { checked: true }, nova.id)).status).toBe(404);
  });
});

describe('GET / PATCH /api/alerts', () => {
  it('9 rules per company with their defaults', async () => {
    const res = await get(u.viewer, '/alerts');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(9);
    expect(res.body.items.find((r: { key: string }) => r.key === 'approval_waiting')).toMatchObject({ on: false });
    expect(res.body.items.find((r: { key: string }) => r.key === 'spending_anomaly')).toMatchObject({
      on: true, recipientsRoles: ['FINANCE'], recipients: ['Finance'],
    });
    expect(res.body.preference).toEqual({ delivery: 'INSTANT', source: 'COMPANY' });
  });

  it('admin changes who hears about an alert (audited); others get 403; bad input 400; companies are separate', async () => {
    const res = await send('patch', u.admin, '/alerts', { key: 'sync_failed', recipientsRoles: ['ADMIN', 'OWNER'] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ key: 'sync_failed', on: true, recipientsRoles: ['ADMIN', 'OWNER'] });
    expect((await audits('alert.update')).length).toBeGreaterThan(0);

    expect((await send('patch', u.finance, '/alerts', { key: 'sync_failed', on: false })).status).toBe(403);
    expect((await send('patch', u.admin, '/alerts', { key: 'nope', on: false })).status).toBe(400);
    expect((await send('patch', u.admin, '/alerts', { key: 'sync_failed' })).status).toBe(400);
    expect((await send('patch', u.admin, '/alerts', { key: 'sync_failed', recipientsRoles: [] })).status).toBe(400);

    await send('patch', u.novaAdmin, '/alerts', { key: 'sync_failed', on: false }, nova.id);
    const acmeRule = (await get(u.admin, '/alerts')).body.items.find((r: { key: string }) => r.key === 'sync_failed');
    expect(acmeRule.on).toBe(true);
  });

  it('switching an alert off stops its notifications (and turning it on does not replay them)', async () => {
    // Off: the worker finds the Adobe spike (and a new one) but nobody in finance hears about it
    expect((await send('patch', u.admin, '/alerts', { key: 'spending_anomaly', on: false })).status).toBe(200);
    await spike('Jira');
    await anomaliesAndAlerts(new Date(), [acme.id]);
    expect(await alertsOf(u.finance.id, 'alert.spending_anomaly')).toHaveLength(0);
    // Other rules still tell people
    expect((await alertsOf(u.finance.id, 'alert.bill_mismatch')).length).toBe(1); // still open, so still told

    // On again (the web app's { enabled }): what came up while off stays quiet
    expect((await send('patch', u.admin, '/alerts', { key: 'spending_anomaly', enabled: true })).status).toBe(200);
    await anomaliesAndAlerts(new Date(), [acme.id]);
    expect(await alertsOf(u.finance.id, 'alert.spending_anomaly')).toHaveLength(0);

    // A new unusual bill now reaches finance, instantly, in the app and by email
    outbox.length = 0;
    await spike('Confluence');
    await anomaliesAndAlerts(new Date(), [acme.id]);
    const got = await alertsOf(u.finance.id, 'alert.spending_anomaly');
    expect(got).toHaveLength(1);
    expect(got[0].title).toMatch(/Confluence: \+\d+%/);
    expect(outbox.some((m) => m.to === u.finance.email && /Confluence/.test(m.subject))).toBe(true);
    // Not sent to roles the rule does not name
    expect(await alertsOf(u.viewer.id, 'alert.spending_anomaly')).toHaveLength(0);
  });

  it('a person who wants a daily digest gets one message at 9 am instead', async () => {
    const pref = await send('put', u.finance, '/alerts/preference', { delivery: 'DAILY_DIGEST' });
    expect(pref.body).toEqual({ delivery: 'DAILY_DIGEST', source: 'YOU' });
    expect((await get(u.finance, '/alerts/preference')).body.delivery).toBe('DAILY_DIGEST');
    expect((await send('put', u.finance, '/alerts/preference', { delivery: 'WEEKLY' })).status).toBe(400);

    await spike('Teams Premium');
    await anomaliesAndAlerts(new Date(), [acme.id]);
    expect(await alertsOf(u.finance.id, 'alert.spending_anomaly')).toHaveLength(1); // still only the earlier one
    const waiting = await withTenant(acme.id, (db) => db.find(AlertDigestItem, { userId: u.finance.id, sentAt: null }));
    expect(waiting.length).toBeGreaterThan(0);

    const sent = await withTenant(acme.id, (db) => sendDigests(db));
    expect(sent.people).toBeGreaterThan(0);
    const digests = await alertsOf(u.finance.id, 'alert.digest');
    expect(digests).toHaveLength(1);
    expect(digests[0].body).toMatch(/Teams Premium/);
    await send('put', u.finance, '/alerts/preference', { delivery: 'INSTANT' });
  });

  it('the choice is per company (RLS), audited, and only for members', async () => {
    const both = await createUser({ memberships: [{ merchantId: acme.id, role: 'VIEWER' }, { merchantId: nova.id, role: 'ADMIN' }] });
    userIds.push(both.id);
    expect((await send('put', both, '/alerts/preference', { delivery: 'DAILY_DIGEST' }, nova.id)).status).toBe(200);
    expect((await get(both, '/alerts/preference', nova.id)).body).toEqual({ delivery: 'DAILY_DIGEST', source: 'YOU' });
    // Acme still uses the company default for this person
    expect((await get(both, '/alerts/preference', acme.id)).body).toEqual({ delivery: 'INSTANT', source: 'COMPANY' });
    const novaLog = await withTenant(nova.id, (db) => db.find(AuditLog, { action: 'alert.preference', actorId: both.id }));
    expect(novaLog).toHaveLength(1);
    expect((await audits('alert.preference')).some((a) => a.actorId === both.id)).toBe(false);
    // Not a member of Acme
    expect((await send('put', u.novaAdmin, '/alerts/preference', { delivery: 'INSTANT' }, acme.id)).status).toBe(403);
    expect((await send('put', both, '/alerts/preference', { delivery: 'INSTANT', userId: u.admin.id }, acme.id)).status).toBe(400);
  });
});

describe('GET / POST /api/reports/scheduled and POST /api/reports/:id/run', () => {
  const body = () => ({
    name: `Leavers and seats ${Math.random().toString(36).slice(2, 7)}`,
    what: 'LICENCES', cron: '0 9 * * 1', recipients: [u.finance.email, u.admin.email], format: 'EXCEL',
  });

  it('lists the reports (paged), newest first; another company has its own', async () => {
    const res = await get(u.viewer, '/reports/scheduled?limit=2');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.nextCursor).toEqual(expect.any(String));
    const all = (await get(u.viewer, '/reports/scheduled')).body.items;
    expect(all.map((r: { name: string }) => r.name)).toEqual(expect.arrayContaining(['Monthly spend summary', 'Weekly renewals coming up']));
    expect(all.find((r: { name: string }) => r.name === 'Monthly spend summary')).toMatchObject({ schedule: '1st of every month, 9 am', format: 'PDF' });
    expect((await get(u.novaAdmin, '/reports/scheduled', nova.id)).body.items).toEqual([]);
    expect((await get(u.admin, '/reports/scheduled?limit=0')).status).toBe(400);
  });

  it('finance sets one up (audited, next run worked out); duplicates 409; roles 403; bad input 400; outsiders 422', async () => {
    const input = body();
    const res = await send('post', u.finance, '/reports/scheduled', input);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: input.name, what: 'LICENCES', format: 'EXCEL', schedule: 'Every Monday, 9 am' });
    expect(new Date(res.body.nextRunAt).getTime()).toBeGreaterThan(Date.now());
    expect((await audits('report.create')).some((a) => a.entityId === res.body.id)).toBe(true);

    expect((await send('post', u.admin, '/reports/scheduled', { ...input, name: input.name.toUpperCase() })).status).toBe(409);
    expect((await send('post', u.viewer, '/reports/scheduled', body())).status).toBe(403);
    expect((await send('post', u.procurement, '/reports/scheduled', body())).status).toBe(403);

    const bad = await send('post', u.admin, '/reports/scheduled', { ...body(), cron: '0 25 * * *', format: 'WORD', recipients: ['nope'] });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fields)).toEqual(expect.arrayContaining(['cron', 'format', 'recipients.0']));
    expect((await send('post', u.admin, '/reports/scheduled', { ...body(), merchantId: nova.id })).status).toBe(400);

    const outside = await send('post', u.admin, '/reports/scheduled', { ...body(), recipients: ['someone@elsewhere.example'] });
    expect(outside.status).toBe(422);
    expect(outside.body.error.code).toBe('RECIPIENT_OUTSIDE_COMPANY');
    // Nova's members are not Acme's people either
    expect((await send('post', u.admin, '/reports/scheduled', { ...body(), recipients: [u.novaAdmin.email] })).status).toBe(422);
  });

  it('"Get it now" emails the report from the latest data, in its format', async () => {
    const created = (await send('post', u.admin, '/reports/scheduled', { ...body(), what: 'ANOMALIES', format: 'PDF' })).body;
    outbox.length = 0;
    const res = await send('post', u.finance, `/reports/${created.id}/run`);
    expect(res.status).toBe(200);
    expect(res.body.message).toBe(`${created.name} is on its way to 2 people`);
    expect(res.body.report.lastRunAt).toEqual(expect.any(String));
    expect(outbox).toHaveLength(2);
    expect(outbox[0].attachments?.[0]).toMatchObject({ contentType: 'application/pdf' });
    expect(outbox[0].attachments![0].content.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await audits('report.run')).some((a) => a.entityId === created.id)).toBe(true);

    const excel = (await send('post', u.admin, '/reports/scheduled', body())).body;
    outbox.length = 0;
    await send('post', u.admin, `/reports/${excel.id}/run`);
    expect(outbox[0].attachments![0].filename).toMatch(/\.xls$/);
    expect(outbox[0].attachments![0].content.toString()).toMatch(/<Worksheet ss:Name="Unused licences">/);

    expect((await send('post', u.viewer, `/reports/${created.id}/run`)).status).toBe(403);
    expect((await send('post', u.admin, `/reports/${created.id}/run`, { now: true })).status).toBe(400);
    expect((await send('post', u.novaAdmin, `/reports/${created.id}/run`, {}, nova.id)).status).toBe(404);
  });

  it('the worker sends reports whose time has come and books the next run', async () => {
    const r = (await send('post', u.admin, '/reports/scheduled', { ...body(), format: 'EMAIL' })).body;
    await withTenant(acme.id, (db) => db.updateOne(ScheduledReport, { _id: r.id }, { $set: { nextRunAt: new Date(Date.now() - 60_000) } }));
    outbox.length = 0;
    const result = await scheduledReports(new Date(), [acme.id]);
    expect(result.sent).toBeGreaterThanOrEqual(1);
    expect(outbox.some((m) => m.subject.startsWith(r.name) && /Unused/.test(m.text))).toBe(true);
    const after = await withTenant(acme.id, (db) => db.findById(ScheduledReport, r.id));
    expect(after!.nextRunAt!.getTime()).toBeGreaterThan(Date.now());
    // Sent by the schedule, not a person: audited with no actor
    const log = (await audits('report.run')).find((a) => a.entityId === r.id);
    expect(log).toMatchObject({ actorId: null, meta: { scheduled: true } });
  });
});

describe('cron schedules (India time)', () => {
  it('works out the next run and describes it', () => {
    // 1 Dec 2026 03:30 UTC = 9:00 in India
    expect(nextRun('0 9 1 * *', new Date('2026-11-15T00:00:00Z'))!.toISOString()).toBe('2026-12-01T03:30:00.000Z');
    expect(nextRun('0 9 * * 1', new Date('2026-12-05T00:00:00Z'))!.toISOString()).toBe('2026-12-07T03:30:00.000Z');
    expect(describeCron('0 9 1 1,4,7,10 *')).toBe('1st of every quarter, 9 am');
    expect(cronProblem('0 9 30 2 *')).toBe('This schedule never runs');
    expect(cronProblem('* * *')).toMatch(/5 parts/);
  });
});
