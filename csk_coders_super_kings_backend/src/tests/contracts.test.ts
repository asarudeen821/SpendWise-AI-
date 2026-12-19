import request from 'supertest';
import app from '../app';
import { simplePdf } from '../lib/pdf';
import { signFileToken, verifyFileToken } from '../lib/signedUrl';
import { withTenant } from '../lib/tenant';
import { App, AuditLog, Contract, ContractReminder, Notification, Vendor } from '../models';
import type { Role } from '../models/Membership';
import { acmeSpec, seedCompany } from '../seeds/company';
import {
  addDays,
  cleanFileName,
  daysToNotice,
  noticeDateOf,
  reminderDates,
  sendDueReminders,
  statusOf,
  termYears,
  todayIst,
} from '../services/contracts.service';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

// The Contracts screen: list + figures + chips, add, change dates, documents (signed links), reminders.

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const users: Partial<Record<Role | 'novaAdmin', User>> = {};
const userIds: string[] = [];

const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const u = (k: keyof typeof users) => users[k]!;

interface Item {
  id: string;
  reference: string | null;
  appName: string | null;
  vendorName: string;
  endDate: string;
  noticeDays: number;
  noticeDate: string;
  daysToNotice: number;
  autoRenew: boolean;
  hasDocument: boolean;
  status: string;
  valuePerYear: { value: number; formatted: string };
}

async function listAll(user: User, merchantId = acme.id, extra = '') {
  const res = await request(app).get(`/api/contracts?limit=100${extra}`).set(as(user, merchantId));
  expect(res.status).toBe(200);
  return res.body as { items: Item[]; total: number; nextCursor: string | null; counts: Record<string, number>; summary: Record<string, unknown> };
}

/** Read the response body as raw bytes. */
const binary = (res: import('supertest').Response, cb: (err: Error | null, body: Buffer) => void) => {
  // In Node, superagent hands the parser the raw response stream.
  const stream = res as unknown as NodeJS.ReadableStream;
  const chunks: Buffer[] = [];
  stream.on('data', (c: Buffer) => chunks.push(c));
  stream.on('end', () => cb(null, Buffer.concat(chunks)));
};

const byApp = (items: Item[], name: string) => items.find((i) => i.appName === name)!;

async function vendorId(merchantId: string, name?: string) {
  const v = await withTenant(merchantId, (db) => db.findOne(Vendor, name ? { name } : {}));
  return v!.id;
}

beforeAll(async () => {
  acme = await createCompany('acme-contracts');
  nova = await createCompany('nova-contracts');
  for (const role of ['OWNER', 'ADMIN', 'PROCUREMENT', 'FINANCE', 'APP_OWNER', 'VIEWER'] as Role[]) {
    users[role] = await createUser({ memberships: [{ merchantId: acme.id, role }] });
    userIds.push(users[role]!.id);
  }
  users.novaAdmin = await createUser({ memberships: [{ merchantId: nova.id, role: 'ADMIN' }] });
  userIds.push(users.novaAdmin.id);

  await withTenant(acme.id, (db) => seedCompany(db, acmeSpec()));
  await withTenant(nova.id, (db) =>
    seedCompany(db, { slug: 'nova', people: 40, apps: 6, vendors: 3, seats: 60, usedPct: 0.8, spend: 900_000, savings: [] }),
  );
}, 120_000);

afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('notice date maths (pure)', () => {
  it('last day to change = end date minus the notice period, across months, years and leap days', () => {
    expect(noticeDateOf('2027-01-03', 30)).toBe('2026-12-04');
    expect(noticeDateOf('2027-03-31', 89)).toBe('2027-01-01');
    expect(noticeDateOf('2028-03-01', 29)).toBe('2028-02-01'); // 2028 is a leap year
    expect(noticeDateOf('2027-03-01', 28)).toBe('2027-02-01');
    expect(noticeDateOf('2026-12-14', 0)).toBe('2026-12-14');
  });

  it('counts days to the notice date: tomorrow is 1, today 0, passed is negative', () => {
    expect(daysToNotice('2027-01-03', 30, '2026-12-03')).toBe(1);
    expect(daysToNotice('2027-01-03', 30, '2026-12-04')).toBe(0);
    expect(daysToNotice('2026-12-07', 7, '2026-12-04')).toBe(-4);
    expect(daysToNotice('2027-01-14', 30, '2026-12-03')).toBe(12);
  });

  it('today is India time', () => {
    expect(todayIst(new Date('2026-12-04T18:29:00Z'))).toBe('2026-12-04');
    expect(todayIst(new Date('2026-12-04T18:31:00Z'))).toBe('2026-12-05');
  });

  it('status: approval first, then missing document, then decide within 30 days if it auto-renews', () => {
    expect(statusOf({ inApproval: true, hasDocument: false, autoRenew: true, daysToNotice: 3 })).toBe('IN_APPROVAL');
    expect(statusOf({ inApproval: false, hasDocument: false, autoRenew: true, daysToNotice: 3 })).toBe('DOCUMENT_MISSING');
    expect(statusOf({ inApproval: false, hasDocument: true, autoRenew: true, daysToNotice: 0 })).toBe('DECIDE_NOW');
    expect(statusOf({ inApproval: false, hasDocument: true, autoRenew: true, daysToNotice: 30 })).toBe('DECIDE_NOW');
    expect(statusOf({ inApproval: false, hasDocument: true, autoRenew: true, daysToNotice: 31 })).toBe('ACTIVE');
    expect(statusOf({ inApproval: false, hasDocument: true, autoRenew: true, daysToNotice: -1 })).toBe('ACTIVE');
    // Not auto-renewing: it ends unless someone signs, so it is not "decide now".
    expect(statusOf({ inApproval: false, hasDocument: true, autoRenew: false, daysToNotice: 5 })).toBe('ACTIVE');
  });

  it('reminders 30, 7 and 1 day before, only those still ahead', () => {
    expect(reminderDates('2027-01-03', 30, '2026-11-01')).toEqual([
      { daysBefore: 30, remindOn: '2026-11-04' },
      { daysBefore: 7, remindOn: '2026-11-27' },
      { daysBefore: 1, remindOn: '2026-12-03' },
    ]);
    expect(reminderDates('2027-01-03', 30, '2026-11-28')).toEqual([{ daysBefore: 1, remindOn: '2026-12-03' }]);
    expect(reminderDates('2027-01-03', 30, '2026-12-05')).toEqual([]);
  });

  it('value a year uses the term; file names are cleaned', () => {
    expect(termYears('2024-04-01', '2027-03-31')).toBe(3);
    expect(termYears('2026-12-01', '2027-01-01')).toBe(1);
    expect(cleanFileName('C:\\fakepath\\Order form.pdf')).toBe('Order form.pdf');
    expect(cleanFileName('../../etc/passwd')).toBe('passwd.pdf');
    expect(cleanFileName('')).toBe('contract.pdf');
  });
});

describe('GET /api/contracts', () => {
  it('seed: 63 contracts for Acme, with figures and chip counts', async () => {
    const body = await listAll(u('VIEWER'));
    expect(body.total).toBe(63);
    expect(body.items).toHaveLength(63);
    expect(body.nextCursor).toBeNull();
    expect(body.counts.all).toBe(63);
    expect(body.counts.missingDocument).toBe(5);
    expect(body.counts.inApproval).toBe(2);
    expect(body.summary.contracts).toBe(63);
    expect(body.summary.missingDocument).toBe(5);

    // Every row's notice date is its end date minus its notice period.
    const today = todayIst();
    for (const c of body.items) {
      expect(c.noticeDate).toBe(addDays(c.endDate, -c.noticeDays));
      expect(c.daysToNotice).toBe(daysToNotice(c.endDate, c.noticeDays, today));
    }

    const docusign = byApp(body.items, 'DocuSign Business');
    expect(docusign.status).toBe('DECIDE_NOW');
    expect(docusign.hasDocument).toBe(true);
    expect(byApp(body.items, 'Zoom Business').status).toBe('IN_APPROVAL');
    expect(byApp(body.items, 'Miro Business').status).toBe('DOCUMENT_MISSING');
    expect(byApp(body.items, 'Figma Organization').hasDocument).toBe(false);
    // The 3-year Microsoft agreement shows its value a year.
    expect(byApp(body.items, 'Microsoft 365 E3').valuePerYear.formatted).toBe('₹69.3 L');

    // Decide now first, then changes in approval, then everything else by end date.
    const rank = (s: string) => (s === 'DECIDE_NOW' ? 0 : s === 'IN_APPROVAL' ? 1 : 2);
    const ranks = body.items.map((c) => rank(c.status));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    const rest = body.items.filter((c) => rank(c.status) === 2).map((c) => c.endDate);
    expect(rest).toEqual([...rest].sort());
  });

  it.each([
    ['notice30', (c: Item) => c.daysToNotice >= 0 && c.daysToNotice <= 30],
    ['autoRenew', (c: Item) => c.autoRenew],
    ['missingDocument', (c: Item) => !c.hasDocument],
    ['decideNow', (c: Item) => c.status === 'DECIDE_NOW' && c.autoRenew],
    ['inApproval', (c: Item) => c.status === 'IN_APPROVAL'],
  ])('?filter=%s returns exactly the matching contracts', async (filter, test) => {
    const all = await listAll(u('VIEWER'));
    const body = await listAll(u('VIEWER'), acme.id, `&filter=${filter}`);
    expect(body.items.length).toBe(all.items.filter(test).length);
    expect(body.items.length).toBe(body.counts[filter]);
    expect(body.items.every(test)).toBe(true);
    expect(body.counts.all).toBe(63); // chip counts never depend on the filter
  });

  it('searches app, vendor and contract name', async () => {
    const body = await listAll(u('VIEWER'), acme.id, '&q=ea-2291');
    expect(body.items.map((c) => c.appName)).toEqual(['Microsoft 365 E3']);
    expect((await listAll(u('VIEWER'), acme.id, '&q=docusign')).total).toBe(1);
  });

  it('pages with a cursor', async () => {
    const first = await request(app).get('/api/contracts?limit=25').set(as(u('VIEWER')));
    expect(first.body.items).toHaveLength(25);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await request(app)
      .get(`/api/contracts?limit=25&cursor=${first.body.nextCursor}`)
      .set(as(u('VIEWER')));
    expect(second.body.items).toHaveLength(25);
    const ids = new Set([...first.body.items, ...second.body.items].map((c: Item) => c.id));
    expect(ids.size).toBe(50);
  });

  it('the app page can ask for one subscription', async () => {
    const appRow = await withTenant(acme.id, (db) => db.findOne(App, { name: 'DocuSign Business' }));
    const res = await request(app).get(`/api/contracts?subscriptionId=${appRow!.id}`).set(as(u('VIEWER')));
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].documentUrl).toMatch(/^\/api\/contract-files\//);
  });

  it('400 on an unknown filter, a bad cursor or limit', async () => {
    for (const qs of ['filter=soon', 'cursor=nope', 'limit=500']) {
      const res = await request(app).get(`/api/contracts?${qs}`).set(as(u('VIEWER')));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it("another company's contracts are invisible (RLS)", async () => {
    const novaList = await listAll(u('novaAdmin'), nova.id);
    expect(novaList.total).toBe(3);
    const acmeIds = new Set((await listAll(u('VIEWER'))).items.map((c) => c.id));
    expect(novaList.items.some((c) => acmeIds.has(c.id))).toBe(false);

    const acmeContract = [...acmeIds][0];
    const res = await request(app).get(`/api/contracts/${acmeContract}`).set(as(u('novaAdmin'), nova.id));
    expect(res.status).toBe(404);
    // And a Nova member can't simply claim to be in Acme.
    const forged = await request(app).get('/api/contracts').set(as(u('novaAdmin'), acme.id));
    expect(forged.status).toBe(403);
  });

  it('401 without a token', async () => {
    const res = await request(app).get('/api/contracts').set('X-Merchant-Id', acme.id);
    expect(res.status).toBe(401);
  });
});

describe('GET /api/contracts/:id/file (signed link)', () => {
  let docusignId: string;
  let miroId: string;

  beforeAll(async () => {
    const all = await listAll(u('VIEWER'));
    docusignId = byApp(all.items, 'DocuSign Business').id;
    miroId = byApp(all.items, 'Miro Business').id;
  });

  it('302 to a 10-minute link that serves the PDF', async () => {
    const res = await request(app).get(`/api/contracts/${docusignId}/file`).set(as(u('VIEWER')));
    expect(res.status).toBe(302);
    expect(res.headers.location).toMatch(/^\/api\/contract-files\/[\w-]+\.[\w-]+$/);

    const token = res.headers.location.split('/').pop()!;
    const claims = verifyFileToken(token);
    expect(claims).not.toBeNull();
    expect(claims).not.toBe('expired');
    const ttl = (claims as { exp: number }).exp - Math.floor(Date.now() / 1000);
    expect(ttl).toBeGreaterThan(9 * 60);
    expect(ttl).toBeLessThanOrEqual(10 * 60);

    const file = await request(app).get(res.headers.location).buffer(true).parse(binary);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-disposition']).toMatch(/^inline; filename="DocuSign_2025.pdf"/);
    expect(Buffer.from(file.body).subarray(0, 5).toString('latin1')).toBe('%PDF-');

    const download = await request(app).get(`${res.headers.location}?download=1`);
    expect(download.headers['content-disposition']).toMatch(/^attachment;/);
  });

  it('?as=json answers the link instead of redirecting', async () => {
    const res = await request(app).get(`/api/contracts/${docusignId}/file?as=json`).set(as(u('APP_OWNER')));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ url: expect.stringMatching(/^\/api\/contract-files\//), expiresAt: expect.any(String), fileName: 'DocuSign_2025.pdf' });
  });

  it('404 when the contract has no document', async () => {
    const res = await request(app).get(`/api/contracts/${miroId}/file`).set(as(u('VIEWER')));
    expect(res.status).toBe(404);
  });

  it('only the owning company gets a link', async () => {
    const res = await request(app).get(`/api/contracts/${docusignId}/file`).set(as(u('novaAdmin'), nova.id));
    expect(res.status).toBe(404);
    expect(res.headers.location).toBeUndefined();
  });

  it('a link made for another company, edited, or expired does not open the file', async () => {
    const ok = await request(app).get(`/api/contracts/${docusignId}/file?as=json`).set(as(u('VIEWER')));
    const token: string = ok.body.url.split('/').pop();
    const [payload, sig] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));

    // Same file key, but signed for Nova: Nova's RLS scope can't see Acme's file.
    const crossCompany = signFileToken(claims.k, nova.id).token;
    expect((await request(app).get(`/api/contract-files/${crossCompany}`)).status).toBe(404);

    // Payload edited to point at Nova: the signature no longer matches.
    const edited = Buffer.from(JSON.stringify({ ...claims, m: nova.id })).toString('base64url');
    expect((await request(app).get(`/api/contract-files/${edited}.${sig}`)).status).toBe(404);

    const expired = signFileToken(claims.k, acme.id, Date.now() - 11 * 60 * 1000).token;
    const res = await request(app).get(`/api/contract-files/${expired}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('LINK_EXPIRED');
  });
});

describe('POST /api/contracts (manual add)', () => {
  let msVendor: string;

  beforeAll(async () => {
    msVendor = await vendorId(acme.id, 'Microsoft');
  });

  const body = (extra: Record<string, unknown> = {}) => ({
    vendorId: msVendor,
    reference: 'Power BI order PO-2026-0101',
    startDate: '2026-04-01',
    endDate: addDays(todayIst(), 120),
    noticeDays: 45,
    value: 1_250_000,
    autoRenew: true,
    ...extra,
  });

  it('adds a contract, audits it and schedules its reminders', async () => {
    const res = await request(app).post('/api/contracts').set(as(u('PROCUREMENT'))).send(body());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      reference: 'Power BI order PO-2026-0101',
      vendorName: 'Microsoft',
      noticeDays: 45,
      noticeDate: addDays(addDays(todayIst(), 120), -45),
      hasDocument: false,
      status: 'DOCUMENT_MISSING',
      extractedBy: 'MANUAL',
      value: { value: 1_250_000, formatted: '₹12.5 L' },
    });

    const id: string = res.body.id;
    const [log, reminders] = await withTenant(acme.id, (db) =>
      Promise.all([
        db.findOne(AuditLog, { action: 'contract.create', entityId: id }),
        db.find(ContractReminder, { contractId: id }).sort({ remindOn: 1 }),
      ]),
    );
    expect(log).not.toBeNull();
    expect(log!.actorId).toBe(u('PROCUREMENT').id);
    expect(Object.keys(log!.meta ?? {}).sort()).toEqual(['appId', 'contractId', 'vendorId']);
    expect(reminders.map((r) => r.daysBefore)).toEqual([30, 7, 1]);
    expect(reminders[0].remindOn).toBe(addDays(res.body.noticeDate, -30));
  });

  it.each(['VIEWER', 'APP_OWNER'] as const)('403 for %s', async (role) => {
    const res = await request(app).post('/api/contracts').set(as(u(role))).send(body());
    expect(res.status).toBe(403);
  });

  it('400: end before start, a merchantId in the body, or another company’s vendor', async () => {
    const backwards = await request(app).post('/api/contracts').set(as(u('ADMIN'))).send(body({ endDate: '2026-01-01' }));
    expect(backwards.status).toBe(400);
    expect(backwards.body.error.fields.endDate).toBe('End date must be after the start date');

    const sneaky = await request(app).post('/api/contracts').set(as(u('ADMIN'))).send(body({ merchantId: nova.id }));
    expect(sneaky.status).toBe(400);

    const novaVendor = await vendorId(nova.id);
    const foreign = await request(app).post('/api/contracts').set(as(u('ADMIN'))).send(body({ vendorId: novaVendor }));
    expect(foreign.status).toBe(400);
    expect(foreign.body.error.fields.vendorId).toBeDefined();

    const badDate = await request(app).post('/api/contracts').set(as(u('ADMIN'))).send(body({ startDate: '2026-02-30' }));
    expect(badDate.status).toBe(400);
  });
});

describe('PATCH /api/contracts/:id (change dates)', () => {
  it('re-schedules reminders when dates change, keeps sent ones, and audits before/after', async () => {
    const all = await listAll(u('VIEWER'));
    const jira = byApp(all.items, 'Jira');
    const sent = await withTenant(acme.id, (db) =>
      db.create(ContractReminder, { contractId: jira.id, daysBefore: 30, remindOn: '2026-01-01', sentAt: new Date() }),
    );

    const newEnd = addDays(todayIst(), 90);
    const res = await request(app).patch(`/api/contracts/${jira.id}`).set(as(u('FINANCE'))).send({ endDate: newEnd, noticeDays: 60 });
    expect(res.status).toBe(200);
    expect(res.body.noticeDate).toBe(addDays(newEnd, -60));

    const [reminders, log] = await withTenant(acme.id, (db) =>
      Promise.all([
        db.find(ContractReminder, { contractId: jira.id }).sort({ remindOn: 1 }),
        db.findOne(AuditLog, { action: 'contract.update', entityId: jira.id }),
      ]),
    );
    const pending = reminders.filter((r) => !r.sentAt);
    expect(pending.map((r) => r.remindOn)).toEqual([30, 7, 1].map((d) => addDays(addDays(newEnd, -60), -d)));
    expect(reminders.some((r) => r.id === sent.id)).toBe(true);
    expect(log!.meta).toMatchObject({
      changed: expect.arrayContaining(['endDate', 'noticeDays']),
      before: { endDate: jira.endDate, noticeDays: jira.noticeDays },
      after: { endDate: newEnd, noticeDays: 60 },
      remindersRescheduled: true,
    });
  });

  it('400 when the new end is before the start; 403 for a viewer; 404 across companies', async () => {
    const all = await listAll(u('VIEWER'));
    const id = all.items[0].id;
    const bad = await request(app).patch(`/api/contracts/${id}`).set(as(u('ADMIN'))).send({ endDate: '2000-01-01' });
    expect(bad.status).toBe(400);
    const empty = await request(app).patch(`/api/contracts/${id}`).set(as(u('ADMIN'))).send({});
    expect(empty.status).toBe(400);
    const viewer = await request(app).patch(`/api/contracts/${id}`).set(as(u('VIEWER'))).send({ noticeDays: 10 });
    expect(viewer.status).toBe(403);
    const other = await request(app).patch(`/api/contracts/${id}`).set(as(u('novaAdmin'), nova.id)).send({ noticeDays: 10 });
    expect(other.status).toBe(404);
  });
});

describe('POST /api/contracts/:id/file (upload a missing document)', () => {
  const pdf = simplePdf('Miro order form', ['Signed']);

  it('stores the PDF, audits it, and the contract is no longer missing its document', async () => {
    const miro = byApp((await listAll(u('VIEWER'))).items, 'Miro Business');
    const res = await request(app)
      .post(`/api/contracts/${miro.id}/file`)
      .set(as(u('ADMIN')))
      .attach('file', pdf, { filename: 'Miro_Order_Form.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ hasDocument: true, document: { fileName: 'Miro_Order_Form.pdf' } });
    expect(res.body.status).not.toBe('DOCUMENT_MISSING');

    const log = await withTenant(acme.id, (db) =>
      db.findOne(AuditLog, { action: 'contract.file.upload', entityId: miro.id }),
    );
    expect(log!.meta).toMatchObject({ fileName: 'Miro_Order_Form.pdf', sizeBytes: pdf.length });

    const link = await request(app).get(`/api/contracts/${miro.id}/file`).set(as(u('VIEWER')));
    const file = await request(app).get(link.headers.location).buffer(true).parse(binary);
    expect(Buffer.compare(Buffer.from(file.body), pdf)).toBe(0);
  });

  it('400 for a file that is not a PDF, or no file', async () => {
    const figma = byApp((await listAll(u('VIEWER'))).items, 'Figma Organization');
    const fake = await request(app)
      .post(`/api/contracts/${figma.id}/file`)
      .set(as(u('ADMIN')))
      .attach('file', Buffer.from('not a pdf at all'), { filename: 'contract.pdf', contentType: 'application/pdf' });
    expect(fake.status).toBe(400);
    expect(fake.body.error.fields.file).toBe('The document must be a PDF');

    const none = await request(app).post(`/api/contracts/${figma.id}/file`).set(as(u('ADMIN')));
    expect(none.status).toBe(400);
  });

  it('403 for a viewer; 404 for another company', async () => {
    const figma = byApp((await listAll(u('VIEWER'))).items, 'Figma Organization');
    const viewer = await request(app)
      .post(`/api/contracts/${figma.id}/file`)
      .set(as(u('VIEWER')))
      .attach('file', pdf, 'x.pdf');
    expect(viewer.status).toBe(403);
    const other = await request(app)
      .post(`/api/contracts/${figma.id}/file`)
      .set(as(u('novaAdmin'), nova.id))
      .attach('file', pdf, 'x.pdf');
    expect(other.status).toBe(404);
  });
});

describe('renewal reminders job', () => {
  it('notifies owners, admins and procurement once, then marks the reminder sent', async () => {
    const salesforce = byApp((await listAll(u('VIEWER'))).items, 'Sales Cloud');
    const result = await withTenant(acme.id, async (db) => {
      await db.deleteMany(ContractReminder, {});
      await db.create(ContractReminder, { contractId: salesforce.id, daysBefore: 7, remindOn: todayIst() });
      const first = await sendDueReminders(db);
      const again = await sendDueReminders(db);
      const notes = await db.find(Notification, { type: 'contract.notice' });
      return { first, again, recipients: notes.map((n) => n.userId), title: notes[0]?.title };
    });
    expect(result.first).toEqual({ due: 1, sent: 1 });
    expect(result.again).toEqual({ due: 0, sent: 0 });
    expect(new Set(result.recipients)).toEqual(new Set([u('OWNER').id, u('ADMIN').id, u('PROCUREMENT').id]));
    expect(result.title).toMatch(/^Last day to change Sales Cloud is /);
  });

  it('a contract row only exists for its company', async () => {
    const count = await withTenant(nova.id, (db) => db.count(Contract));
    expect(count).toBe(3);
  });
});
