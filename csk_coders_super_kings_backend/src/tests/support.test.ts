import request from 'supertest';
import app from '../app';
import * as auditLib from '../lib/audit';
import * as mailer from '../lib/mailer';
import { SupportTicket } from '../models';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const u = {} as Record<'acmeUser' | 'other' | 'loner', User>;
const userIds: string[] = [];

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);
const MESSAGE = 'The savings total on the overview looks wrong.';

const post = (user: User | null, merchantId?: string) => {
  const r = request(app).post('/api/support/tickets').set('User-Agent', 'Mozilla/5.0 (Test) Chrome/130');
  if (user) r.set('Authorization', bearer(user));
  if (merchantId) r.set('X-Merchant-Id', merchantId);
  return r;
};
const basic = (user: User, merchantId?: string) => post(user, merchantId).field('topic', 'BILLING').field('message', MESSAGE);

/** Tickets belonging to `userId`. */
const ticketsVisibleTo = (userId: string) =>
  SupportTicket.find({ userId }).sort({ ticketNo: 1 });

beforeAll(async () => {
  acme = await createCompany('sup-acme');
  nova = await createCompany('sup-nova', true); // paused: support is still allowed for members
  const mk = async (memberships: { merchantId: string; role: 'VIEWER' | 'ADMIN' }[]) => {
    const x = await createUser({ memberships });
    userIds.push(x.id);
    return x;
  };
  u.acmeUser = await mk([{ merchantId: acme.id, role: 'VIEWER' }]);
  u.other = await mk([{ merchantId: nova.id, role: 'ADMIN' }]);
  u.loner = await mk([]);
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('POST /api/support/tickets', () => {
  it('happy path: SW- number, saved with user, company and browser, both mails sent, audited without the message', async () => {
    const auditSpy = jest.spyOn(auditLib, 'writeAudit');
    const before = mailer.outbox.length;

    const res = await basic(u.acmeUser, acme.id)
      .field('browser', JSON.stringify({ viewport: '1440x900', timezone: 'Asia/Kolkata', path: '/overview' }))
      .attach('screenshot', PNG, { filename: 'shot.png', contentType: 'image/png' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ topic: 'BILLING', status: 'OPEN', hasScreenshot: true });
    expect(res.body.ticketNumber).toMatch(/^SW-\d{5,}$/);
    expect(Number(res.body.ticketNumber.slice(3))).toBeGreaterThanOrEqual(10423);
    expect(new Date(res.body.createdAt).toISOString()).toBe(res.body.createdAt);

    const [row] = (await ticketsVisibleTo(u.acmeUser.id)).filter((t) => t.id === res.body.id);
    expect(row).toMatchObject({
      userId: u.acmeUser.id, merchantId: acme.id, topic: 'BILLING', message: MESSAGE, screenshotMime: 'image/png',
      screenshotBytes: PNG.length, userAgent: 'Mozilla/5.0 (Test) Chrome/130',
      browserInfo: { viewport: '1440x900', timezone: 'Asia/Kolkata', path: '/overview' },
    });
    expect(Buffer.compare(row.screenshot!, PNG)).toBe(0);

    const mails = mailer.outbox.slice(before);
    expect(mails).toHaveLength(2);
    const toSupport = mails.find((m) => m.to === 'support@spendwise.example')!;
    expect(toSupport.subject).toContain(res.body.ticketNumber);
    expect(toSupport.text).toContain(MESSAGE);
    expect(toSupport.text).toContain(acme.name);
    expect(toSupport.attachments).toEqual([
      expect.objectContaining({ filename: `${res.body.ticketNumber}-screenshot.png`, contentType: 'image/png' }),
    ]);
    const toUser = mails.find((m) => m.to === u.acmeUser.email)!;
    expect(toUser.subject).toContain(res.body.ticketNumber);
    expect(toUser.attachments).toBeUndefined();

    expect(auditSpy).toHaveBeenCalledTimes(1);
    const [who, action, entityType, entityId, summary, meta] = auditSpy.mock.calls[0];
    expect(who).toMatchObject({ merchantId: null, actorId: u.acmeUser.id });
    expect([action, entityType, entityId]).toEqual(['support_ticket.create', 'SupportTicket', res.body.id]);
    expect(summary).toContain(res.body.ticketNumber);
    expect(meta).toEqual({ ticketNumber: res.body.ticketNumber, topic: 'BILLING', merchantId: acme.id, hasScreenshot: true, screenshotBytes: PNG.length });
    expect(JSON.stringify(meta)).not.toContain(MESSAGE);
  });

  it('numbers increase; JPG accepted; no company header -> merchantId null; a user with no company may file', async () => {
    const a = await basic(u.loner);
    const b = await basic(u.loner).attach('screenshot', JPG, { filename: 'shot.jpg', contentType: 'image/jpeg' });
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(Number(b.body.ticketNumber.slice(3))).toBeGreaterThan(Number(a.body.ticketNumber.slice(3)));
    const rows = await ticketsVisibleTo(u.loner.id);
    expect(rows.find((t) => t.id === a.body.id)).toMatchObject({ merchantId: null, screenshot: null, browserInfo: null });
    expect(rows.find((t) => t.id === b.body.id)).toMatchObject({ screenshotMime: 'image/jpeg' });
  });

  it('a paused company the user belongs to is still recorded', async () => {
    const res = await basic(u.other, nova.id);
    expect(res.status).toBe(201);
    expect((await ticketsVisibleTo(u.other.id)).find((t) => t.id === res.body.id)?.merchantId).toBe(nova.id);
  });

  describe('validation (400, nothing saved, no mail)', () => {
    const cases: [string, (u: User) => request.Test, string][] = [
      ['missing topic', (x) => post(x).field('message', MESSAGE), 'topic'],
      ['bad topic', (x) => post(x).field('topic', 'NOPE').field('message', MESSAGE), 'topic'],
      ['missing message', (x) => post(x).field('topic', 'BUG'), 'message'],
      ['9-char message', (x) => post(x).field('topic', 'BUG').field('message', '123456789'), 'message'],
      ['blank message', (x) => post(x).field('topic', 'BUG').field('message', '              '), 'message'],
      ['2001-char message', (x) => post(x).field('topic', 'BUG').field('message', 'x'.repeat(2001)), 'message'],
      ['unknown field', (x) => basic(x).field('merchantId', '00000000-0000-0000-0000-000000000000'), 'body'], // never trusted from the body
      ['browser not JSON', (x) => basic(x).field('browser', '{oops'), 'browser'],
      ['browser unknown key', (x) => basic(x).field('browser', JSON.stringify({ cookie: 'x' })), 'browser'],
      ['5 MB + 1 byte', (x) => basic(x).attach('screenshot', Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024 + 1 - PNG.length)]), { filename: 'big.png', contentType: 'image/png' }), 'screenshot'],
      ['gif', (x) => basic(x).attach('screenshot', Buffer.from('GIF89a......'), { filename: 'a.gif', contentType: 'image/gif' }), 'screenshot'],
      ['text renamed .png', (x) => basic(x).attach('screenshot', Buffer.from('just some text, honest'), { filename: 'fake.png', contentType: 'image/png' }), 'screenshot'],
      ['two screenshots', (x) => basic(x).attach('screenshot', PNG, { filename: 'a.png', contentType: 'image/png' }).attach('screenshot', PNG, { filename: 'b.png', contentType: 'image/png' }), 'screenshot'],
      ['file in another field', (x) => basic(x).attach('photo', PNG, { filename: 'a.png', contentType: 'image/png' }), 'screenshot'],
    ];

    it.each(cases)('%s', async (_name, build, field) => {
      const user = await createUser();
      userIds.push(user.id);
      const before = mailer.outbox.length;
      const res = await build(user);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.fields[field]).toEqual(expect.any(String));
      expect(await ticketsVisibleTo(user.id)).toHaveLength(0);
      expect(mailer.outbox.length).toBe(before);
    });
  });

  it('401 signed out; 403 for a company the user is not in; 400 for a non-uuid company header', async () => {
    expect((await post(null).field('topic', 'BUG').field('message', MESSAGE)).status).toBe(401);
    const forbidden = await basic(u.acmeUser, nova.id);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
    const bad = await basic(u.acmeUser, 'not-a-uuid');
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields['X-Merchant-Id']).toBeDefined();
  });

  it("a user's ticket query never sees another user's tickets", async () => {
    const res = await basic(u.acmeUser, acme.id);
    expect(res.status).toBe(201);
    expect((await ticketsVisibleTo(u.other.id)).map((t) => t.id)).not.toContain(res.body.id);
  });

  it('a failing mailer does not fail the request: 201 and the ticket is saved', async () => {
    jest.spyOn(mailer, 'sendMail').mockRejectedValue(new Error('smtp down'));
    const res = await basic(u.acmeUser);
    expect(res.status).toBe(201);
    expect((await ticketsVisibleTo(u.acmeUser.id)).map((t) => t.id)).toContain(res.body.id);
  });

  describe('rate limit', () => {
    beforeEach(() => { process.env.ENABLE_RATE_LIMIT = 'true'; });
    afterEach(() => { delete process.env.ENABLE_RATE_LIMIT; });

    it('5 tickets per user per hour; the 6th is 429 and not saved; other users are unaffected', async () => {
      const user = await createUser();
      const bystander = await createUser();
      userIds.push(user.id, bystander.id);
      for (let i = 0; i < 5; i++) expect((await basic(user)).status).toBe(201);

      const sixth = await basic(user).attach('screenshot', PNG, { filename: 'a.png', contentType: 'image/png' });
      expect(sixth.status).toBe(429);
      expect(sixth.body.error.code).toBe('RATE_LIMITED');
      expect(await ticketsVisibleTo(user.id)).toHaveLength(5);

      expect((await basic(bystander)).status).toBe(201);
    });
  });
});
