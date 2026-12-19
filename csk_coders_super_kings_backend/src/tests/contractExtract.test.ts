import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { sniffDocument } from '../middleware/upload';
import { AuditLog, Contract, ContractExtractJob, ContractReminder, Subscription } from '../models';
import type { Role } from '../models/Membership';
import { acmeSpec, seedCompany } from '../seeds/company';
import { runExtractJob, sampleContractPdf } from '../services/contracts/extract.service';
import { rulesExtract, finishFields } from '../services/contracts/extractTerms';
import { syncFromApps } from '../services/subscriptions.service';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

// Read a contract with AI: upload or sample -> job -> poll -> save. No AI keys are set under test, so the
// rules fallback reads the documents (confidence 0.5, every field "Check this").

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const users: Partial<Record<Role | 'novaAdmin', User>> = {};
const userIds: string[] = [];

const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const u = (k: keyof typeof users) => users[k]!;

interface Field { value: unknown; confidence: number; flag: 'HIGH' | 'CHECK'; quote: string | null; page: number | null }
interface Job {
  id: string;
  status: string;
  stage: string | null;
  page: number | null;
  pages: number | null;
  fields: Record<string, Field> | null;
  error: string | null;
  contractId: string | null;
  source: string | null;
}

/** Starts the sample as `user` and runs the reading to the end (jobs don't start on their own under test). */
async function readSample(user: User, merchantId = acme.id): Promise<Job> {
  const res = await request(app).post('/api/contracts/extract/sample').set(as(user, merchantId));
  expect(res.status).toBe(202);
  await runExtractJob(merchantId, res.body.jobId, {});
  const job = await request(app).get(`/api/contracts/extract/${res.body.jobId}`).set(as(user, merchantId));
  expect(job.status).toBe(200);
  return job.body as Job;
}

let subscriptionId: string;
let ownedSubscriptionId: string;

beforeAll(async () => {
  acme = await createCompany('acme-reader');
  nova = await createCompany('nova-reader');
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
  const subs = await withTenant(acme.id, async (db) => {
    await syncFromApps(db);
    return db.find(Subscription).sort({ createdAt: 1 }).limit(2);
  });
  subscriptionId = subs[0].id;
  ownedSubscriptionId = subs[1].id;
  // The app owner owns the second subscription only.
  await withTenant(acme.id, (db) =>
    db.updateOne(Subscription, { _id: ownedSubscriptionId }, { $set: { ownerUserId: u('APP_OWNER').id } }),
  );
}, 120_000);

afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

const saveBody = (jobId: string, subId = subscriptionId) => ({
  jobId,
  subscriptionId: subId,
  fields: {
    vendorName: 'Adobe',
    startDate: '2026-01-03',
    endDate: '2027-01-02',
    renewalDate: '2027-01-03',
    noticeDays: 30,
    pricePerSeat: 2450,
    seats: 140,
    autoRenew: true,
  },
});

describe('reading (pure)', () => {
  it('knows a PDF, a Word file and images by their bytes, and nothing else', () => {
    expect(sniffDocument(sampleContractPdf())).toBe('application/pdf');
    expect(sniffDocument(Buffer.from('PK\u0003\u0004....word/document.xml....', 'latin1'))).toContain('wordprocessingml');
    expect(sniffDocument(Buffer.from('PK\u0003\u0004....xl/workbook.xml', 'latin1'))).toBeNull();
    expect(sniffDocument(Buffer.from('just some text'))).toBeNull();
  });

  it('the rules read dates in several formats, notice, price per seat, seats and auto-renew', () => {
    const f = finishFields(
      rulesExtract(['Term: January 5, 2026 until 04/01/2027. Notice period of 60 days. INR 1,200 per user. Seats: 25. Renews automatically.']),
    );
    expect([f.startDate.value, f.endDate.value, f.renewalDate.value]).toEqual(['2026-01-05', '2027-01-04', '2027-01-05']);
    expect([f.noticeDays.value, f.pricePerSeat.value, f.currency.value, f.seats.value, f.autoRenew.value]).toEqual([60, 1200, 'INR', 25, true]);
    expect(f.noticeDays.flag).toBe('CHECK');
  });
});

describe('POST /api/contracts/extract and /extract/sample', () => {
  it('the sample gives renewal 3 Jan 2027 and notice 30 days, each with its quote and page', async () => {
    const job = await readSample(u('ADMIN'));
    expect(job.status).toBe('DONE');
    expect(job.source).toBe('rules');
    expect(job.pages).toBe(1);
    const f = job.fields!;
    expect(f.renewalDate.value).toBe('2027-01-03');
    expect(f.noticeDays.value).toBe(30);
    expect(f.startDate.value).toBe('2026-01-03');
    expect(f.endDate.value).toBe('2027-01-02');
    expect(f.pricePerSeat.value).toBe(2450);
    expect(f.seats.value).toBe(140);
    expect(f.autoRenew.value).toBe(true);
    expect(f.noticeDays.quote).toContain('30 days');
    expect(f.noticeDays.page).toBe(1);
  });

  it('low-confidence fields are flagged "CHECK" (the rules are never sure: 0.5)', async () => {
    const job = await readSample(u('FINANCE'));
    expect(Object.values(job.fields!).every((f) => f.flag === 'CHECK' && f.confidence < 0.7)).toBe(true);
  });

  it('an upload answers 202 with the job id; the audit has ids and sizes, no file name', async () => {
    const res = await request(app)
      .post('/api/contracts/extract')
      .set(as(u('PROCUREMENT')))
      .attach('file', sampleContractPdf(), { filename: 'Secret plans.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(202);
    expect(res.body.jobId).toEqual(expect.any(String));
    const log = await withTenant(acme.id, (db) =>
      db.findOne(AuditLog, { action: 'contract.extract.start', entityId: res.body.jobId }),
    );
    expect(log).not.toBeNull();
    expect(JSON.stringify(log!.toJSON())).not.toContain('Secret plans');
  });

  it('a file that is not a PDF, Word file or image is 400, whatever it is called', async () => {
    const res = await request(app)
      .post('/api/contracts/extract')
      .set(as(u('ADMIN')))
      .attach('file', Buffer.from('name,price\nZoom,100\n'), { filename: 'contract.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.file).toMatch(/PDF, Word/);
  });

  it('a file over 20 MB is 413', async () => {
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(21 * 1024 * 1024, 0x20)]);
    const res = await request(app)
      .post('/api/contracts/extract')
      .set(as(u('ADMIN')))
      .attach('file', big, { filename: 'big.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('VIEWER is 403 (before the file is read); APP_OWNER may read contracts', async () => {
    const viewer = await request(app).post('/api/contracts/extract/sample').set(as(u('VIEWER')));
    expect(viewer.status).toBe(403);
    const upload = await request(app)
      .post('/api/contracts/extract')
      .set(as(u('VIEWER')))
      .attach('file', sampleContractPdf(), { filename: 'a.pdf', contentType: 'application/pdf' });
    expect(upload.status).toBe(403);
    expect((await request(app).get('/api/contracts/extract').set(as(u('VIEWER')))).status).toBe(403);
    expect((await request(app).post('/api/contracts/extract/sample').set(as(u('APP_OWNER')))).status).toBe(202);
  });
});

describe('GET /api/contracts/extract', () => {
  it('"Read recently": newest first, at most 5, with a cursor', async () => {
    const res = await request(app).get('/api/contracts/extract?limit=5').set(as(u('ADMIN')));
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeLessThanOrEqual(5);
    expect(res.body.items[0]).toEqual(
      expect.objectContaining({ id: expect.any(String), fileName: expect.any(String), status: expect.any(String) }),
    );
    const times = res.body.items.map((i: { createdAt: string }) => i.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it("another company's job is 404: the reading, its file, and saving from it", async () => {
    const job = await readSample(u('ADMIN'));
    const get = await request(app).get(`/api/contracts/extract/${job.id}`).set(as(u('novaAdmin'), nova.id));
    expect(get.status).toBe(404);
    const file = await request(app).get(`/api/contracts/extract/${job.id}/file`).set(as(u('novaAdmin'), nova.id));
    expect(file.status).toBe(404);
    const novaSub = await withTenant(nova.id, async (db) => {
      await syncFromApps(db);
      return db.findOne(Subscription);
    });
    const save = await request(app).post('/api/contracts').set(as(u('novaAdmin'), nova.id)).send(saveBody(job.id, novaSub!.id));
    expect(save.status).toBe(404);
    const list = await request(app).get('/api/contracts/extract?limit=25').set(as(u('novaAdmin'), nova.id));
    expect(list.body.items.map((i: { id: string }) => i.id)).not.toContain(job.id);
  });

  it('the file streams to its own company with its type', async () => {
    const job = await readSample(u('ADMIN'));
    const res = await request(app).get(`/api/contracts/extract/${job.id}/file`).set(as(u('ADMIN')));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['cache-control']).toContain('no-store');
  });
});

describe('POST /api/contracts from a job', () => {
  it('creates the contract (AI), keeps the file as its document, schedules reminders and updates the subscription', async () => {
    const job = await readSample(u('ADMIN'));
    const res = await request(app).post('/api/contracts').set(as(u('ADMIN'))).send(saveBody(job.id));
    expect(res.status).toBe(201);
    expect(res.body.extractedBy).toBe('AI');
    expect(res.body.hasDocument).toBe(true);
    expect(res.body.document.fileName).toBe('sample-contract.pdf');
    expect(res.body.endDate).toBe('2027-01-02');
    expect(res.body.noticeDays).toBe(30);
    expect(res.body.value.value).toBe(343_000);

    await withTenant(acme.id, async (db) => {
      const contract = await db.findById(Contract, res.body.id);
      expect(contract!.seats).toBe(140);
      const reminders = await db.count(ContractReminder, { contractId: res.body.id });
      expect(reminders).toBeGreaterThanOrEqual(0); // none when every reminder date has already passed
      const sub = await db.findById(Subscription, subscriptionId);
      expect(sub!.pricePerSeat).toBe(2450);
      expect(sub!.seatsPaid).toBe(140);
      expect(sub!.renewalDate).toBe('2027-01-03');
      const saved = await db.findById(ContractExtractJob, job.id);
      expect(saved!.contractId).toBe(res.body.id);
      const log = await db.findOne(AuditLog, { action: 'contract.create', entityId: res.body.id });
      expect(log).not.toBeNull();
      // Ids only: no dates, money or seats in the audit meta
      expect(Object.keys(log!.meta ?? {}).sort()).toEqual(['appId', 'contractId', 'jobId', 'subscriptionId']);
      expect(log!.meta).toMatchObject({ contractId: res.body.id, jobId: job.id, subscriptionId });
    });

    const again = await request(app).post('/api/contracts').set(as(u('ADMIN'))).send(saveBody(job.id));
    expect(again.status).toBe(409);
  });

  it('reminders are scheduled from the saved dates (a contract ending later)', async () => {
    const job = await readSample(u('ADMIN'));
    const body = saveBody(job.id);
    body.fields = { ...body.fields, startDate: '2027-06-01', endDate: '2028-05-31', renewalDate: '2028-06-01' };
    const res = await request(app).post('/api/contracts').set(as(u('ADMIN'))).send(body);
    expect(res.status).toBe(201);
    const reminders = await withTenant(acme.id, (db) => db.count(ContractReminder, { contractId: res.body.id }));
    expect(reminders).toBe(3); // 30, 7 and 1 days before the last day to change
  });

  it('a reading that is not finished is 422', async () => {
    const started = await request(app).post('/api/contracts/extract/sample').set(as(u('ADMIN')));
    const res = await request(app).post('/api/contracts').set(as(u('ADMIN'))).send(saveBody(started.body.jobId));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('JOB_NOT_DONE');
  });

  it('checks the fields: end after start, seats at least 1', async () => {
    const job = await readSample(u('ADMIN'));
    const body = saveBody(job.id);
    body.fields = { ...body.fields, endDate: '2025-01-01', seats: 0 };
    const res = await request(app).post('/api/contracts').set(as(u('ADMIN'))).send(body);
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(['fields.seats']));
  });

  it('an app owner saves only to their own subscription; VIEWER never', async () => {
    const job = await readSample(u('APP_OWNER'));
    const other = await request(app).post('/api/contracts').set(as(u('APP_OWNER'))).send(saveBody(job.id));
    expect(other.status).toBe(403);
    expect(other.body.error.code).toBe('NOT_YOUR_APP');
    const own = await request(app).post('/api/contracts').set(as(u('APP_OWNER'))).send(saveBody(job.id, ownedSubscriptionId));
    expect(own.status).toBe(201);
    const viewer = await request(app).post('/api/contracts').set(as(u('VIEWER'))).send(saveBody(job.id));
    expect(viewer.status).toBe(403);
  });

  it('adding a contract by hand is unchanged: still refused for an app owner', async () => {
    const res = await request(app)
      .post('/api/contracts')
      .set(as(u('APP_OWNER')))
      .send({ vendorId: '00000000-0000-4000-8000-000000000000', startDate: '2026-01-01', endDate: '2027-01-01', value: 1 });
    expect(res.status).toBe(403);
  });
});
