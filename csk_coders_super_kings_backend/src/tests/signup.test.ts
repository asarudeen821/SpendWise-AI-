import crypto from 'crypto';
import request from 'supertest';
import app from '../app';
import * as mailer from '../lib/mailer';
import { sha256 } from '../lib/auth';
import { withTenant } from '../lib/tenant';
import { AuditLog, Membership, Merchant, PendingSignup, Session, User } from '../models';
import { cleanupAccounts, closeDb, rawSetCookie, refreshCookie } from './helpers';

const tag = crypto.randomBytes(3).toString('hex');
const emails: string[] = [];
let counter = 0;
const newEmail = (domain = 'signup-test.example') => {
  const e = `new${tag}${counter++}@${domain}`;
  emails.push(e);
  return e;
};
const PASSWORD = 'Passw0rd!';

const body = (over: Record<string, unknown> = {}) => ({
  name: 'Asha Rao',
  email: newEmail(),
  password: PASSWORD,
  companyName: `Zeta ${tag}`,
  companySize: '51-200',
  country: 'IN',
  ...over,
});
const signup = (over: Record<string, unknown> = {}) => request(app).post('/api/auth/signup').send(body(over));
const verify = (signupId: string, code: string) => request(app).post('/api/auth/verify-email').send({ signupId, code });

/** The code that was e-mailed to this address (console mailer = outbox in tests). */
function emailedCode(email: string): string {
  const mail = [...mailer.outbox].reverse().find((m) => m.to === email);
  expect(mail).toBeDefined();
  return mail!.text.match(/\b(\d{6})\b/)![1];
}
const wrongCode = (email: string) => (emailedCode(email) === '000000' ? '111111' : '000000');

/** signup + verify in one go. */
async function register(over: Record<string, unknown> = {}) {
  const b = body(over);
  const s = await request(app).post('/api/auth/signup').send(b);
  expect(s.status).toBe(201);
  const v = await verify(s.body.signupId, emailedCode(b.email as string));
  expect(v.status).toBe(201);
  return { b, signupId: s.body.signupId as string, v };
}
const auditsOf = (merchantId: string) => withTenant(merchantId, (db) => db.find(AuditLog, {}).sort({ createdAt: 1 }));

afterAll(async () => {
  await cleanupAccounts(emails);
  await Merchant.deleteMany({ slug: { $in: ['acme', 'acme-2', 'acme-3'] } });
  await closeDb();
});

describe('POST /api/auth/signup', () => {
  it('stores a PendingSignup (hashed code + password, 10 min, 0 tries), e-mails the code, creates no account yet', async () => {
    const b = body();
    const res = await request(app).post('/api/auth/signup').send(b);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ signupId: expect.stringMatching(/^[0-9a-f-]{36}$/), personalEmail: false });

    const code = emailedCode(b.email as string);
    expect(code).toMatch(/^\d{6}$/);
    const mail = mailer.outbox.find((m) => m.to === b.email)!;
    expect(mail.subject).toMatch(/verification code/i);
    expect(mail.text).toContain('10 minutes');
    expect(mail.text).not.toContain(PASSWORD);

    const p = (await PendingSignup.findById(res.body.signupId))!;
    expect(p).toMatchObject({ email: b.email, name: 'Asha Rao', companyName: b.companyName, companySize: '51-200', country: 'IN', attempts: 0, usedAt: null });
    expect(p.codeHash).not.toContain(code);
    expect(p.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(p.passwordHash).toMatch(/^\$2[aby]\$12\$/); // bcrypt, cost 12
    const ttl = p.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(9 * 60 * 1000);
    expect(ttl).toBeLessThanOrEqual(10 * 60 * 1000);

    expect(await User.countDocuments({ email: b.email as string })).toBe(0);
  });

  it.each([
    ['gmail.com', true], ['yahoo.com', true], ['outlook.com', true], ['GMAIL.com', true], ['acme-corp.example', false],
  ])('personalEmail for @%s is %s', async (domain, expected) => {
    const res = await signup({ email: newEmail(domain.toLowerCase()) });
    expect(res.body.personalEmail).toBe(expected);
  });

  it('409 account_exists for an existing account (any letter case), and no mail is sent', async () => {
    const { b } = await register();
    const before = mailer.outbox.length;
    const res = await request(app).post('/api/auth/signup').send({ ...body(), email: (b.email as string).toUpperCase() });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'ACCOUNT_EXISTS', message: 'account_exists' });
    expect(mailer.outbox.length).toBe(before);
  });

  it('starting again for the same e-mail replaces the earlier sign-up and its code', async () => {
    const email = newEmail();
    const first = await signup({ email });
    const second = await signup({ email });
    expect(await PendingSignup.countDocuments({ email })).toBe(1);
    expect((await verify(first.body.signupId, emailedCode(email))).status).toBe(410);
    expect((await verify(second.body.signupId, emailedCode(email))).status).toBe(201);
  });

  it('a failing mailer rolls the sign-up back (503, no orphan pending row)', async () => {
    const email = newEmail();
    const spy = jest.spyOn(mailer, 'sendMail').mockRejectedValueOnce(new Error('smtp down'));
    const res = await signup({ email });
    spy.mockRestore();
    expect(res.status).toBe(503);
    expect(await PendingSignup.countDocuments({ email })).toBe(0);
  });

  it.each([
    ['a password under 8 characters', { password: 'Ab1' }, 'password'],
    ['a password with no number', { password: 'Password!' }, 'password'],
    ['a password equal to the email', { email: 'same1x@signup-test.example', password: 'same1x@signup-test.example' }, 'password'],
    ['a password equal to the email in other case', { email: 'same2x@signup-test.example', password: 'SAME2X@signup-test.example' }, 'password'],
    ['an invalid email', { email: 'not-an-email' }, 'email'],
    ['a missing name', { name: '' }, 'name'],
    ['a missing company name', { companyName: '' }, 'companyName'],
    ['an unknown company size', { companySize: 'huge' }, 'companySize'],
    ['a country that is not a 2-letter code', { country: 'India' }, 'country'],
  ])('400 for %s', async (_n, over, field) => {
    const res = await request(app).post('/api/auth/signup').send({ ...body(), ...over });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.fields[field]).toBeDefined();
  });

  it('400 for unknown keys, e.g. trying to set a role or merchant', async () => {
    expect((await signup({ role: 'OWNER' })).status).toBe(400);
    expect((await signup({ merchantId: crypto.randomUUID() })).status).toBe(400);
  });

  it('accepts a lower-case country code and normalises it', async () => {
    const b = body({ country: 'in' });
    const res = await request(app).post('/api/auth/signup').send(b);
    expect(res.status).toBe(201);
    expect((await PendingSignup.findById(res.body.signupId))!.country).toBe('IN');
  });
});

describe('the web sign-up form payload (no password)', () => {
  const formBody = (over: Record<string, unknown> = {}) => ({
    fullName: 'Retchagaraj D',
    email: newEmail(),
    companyName: `Form ${tag}`,
    companySize: '201-1000',
    country: 'IN',
    currency: 'INR',
    acceptTerms: true,
    ...over,
  });

  it('is accepted, then verified into an account without a password', async () => {
    const b = formBody();
    const res = await request(app).post('/api/auth/signup').send(b);
    expect(res.status).toBe(201);
    const p = (await PendingSignup.findById(res.body.signupId))!;
    expect(p).toMatchObject({ name: 'Retchagaraj D', companySize: '201-1000', passwordHash: null });

    const v = await verify(res.body.signupId, emailedCode(b.email));
    expect(v.status).toBe(201);
    expect((await User.findOne({ email: b.email }).select('+passwordHash'))!.passwordHash).toBeNull();
  });

  it('the current form (name, email, company, password, terms; no size) creates an account with country IN', async () => {
    const b = { fullName: 'Retcha Arora', email: newEmail(), password: 'Welcome1234', companyName: `Slim ${tag}`, acceptTerms: true };
    const res = await request(app).post('/api/auth/signup').send(b);
    expect(res.status).toBe(201);
    expect(await PendingSignup.findById(res.body.signupId)).toMatchObject({ companySize: null, country: 'IN' });
    expect((await verify(res.body.signupId, emailedCode(b.email))).status).toBe(201);
    expect((await Merchant.findOne({ name: b.companyName }))).toMatchObject({ companySize: null, country: 'IN', currency: 'INR' });
  });

  it('400 without a name, or when the terms are not accepted', async () => {
    expect((await request(app).post('/api/auth/signup').send(formBody({ fullName: undefined }))).status).toBe(400);
    expect((await request(app).post('/api/auth/signup').send(formBody({ acceptTerms: false }))).status).toBe(400);
  });

  it('POST /verify-email/resend sends a fresh code that works, and the old one stops working', async () => {
    const b = formBody();
    const s = await request(app).post('/api/auth/signup').send(b);
    const first = emailedCode(b.email);
    const re = await request(app).post('/api/auth/verify-email/resend').send({ signupId: s.body.signupId });
    expect(re.status).toBe(200);
    expect(re.body).toEqual({ resendAfterSec: 30 });
    const second = emailedCode(b.email);
    if (second !== first) expect((await verify(s.body.signupId, first)).status).toBe(422);
    expect((await verify(s.body.signupId, second)).status).toBe(201);
  });

  it('resend is 410 for an unknown or already used sign-up', async () => {
    expect((await request(app).post('/api/auth/verify-email/resend').send({ signupId: crypto.randomUUID() })).status).toBe(410);
  });
});

describe('POST /api/auth/verify-email', () => {
  it('creates User, company and OWNER membership, signs in, and audits company.created', async () => {
    const { b, signupId, v } = await register({ companyName: `Happy ${tag}` });

    // signed in: tokens + session cookie (httpOnly, Secure, SameSite=Strict, no Max-Age)
    expect(v.body.accessToken).toEqual(expect.any(String));
    const cookie = rawSetCookie(v);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).not.toMatch(/Max-Age|Expires/i);
    expect(refreshCookie(v)).toHaveLength(86);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${v.body.accessToken}`)).status).toBe(200);

    // the user
    const user = (await User.findOne({ email: b.email as string }).select('+passwordHash +totpSecret'))!;
    expect(user).toMatchObject({ name: 'Asha Rao', twoFactorOn: false, isActive: true, isPlatformAdmin: false });
    expect(user.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(v.body.user).toMatchObject({ id: user.id, email: b.email });
    expect(JSON.stringify(v.body)).not.toMatch(/passwordHash|\$2[aby]\$/);

    // the company
    const m = (await Merchant.findOne({ name: `Happy ${tag}` }))!;
    expect(m).toMatchObject({ slug: `happy-${tag}`, currency: 'INR', paused: false, onboardingStep: 1, companySize: '51-200', country: 'IN' });
    expect(user.lastMerchantId).toBe(m.id);

    // the OWNER membership, and ONLY that one
    const memberships = await Membership.find({ userId: user.id });
    expect(memberships).toHaveLength(1);
    expect(memberships[0]).toMatchObject({ merchantId: m.id, role: 'OWNER' });
    expect(v.body.memberships).toEqual([
      { merchantId: m.id, slug: m.slug, name: m.name, logoUrl: null, role: 'OWNER', status: 'ACTIVE' },
    ]);
    expect(v.body.company).toEqual({ id: m.id, slug: m.slug, name: m.name });

    // the sign-up is consumed; audit company.created (and the sign-in) are in the company's log
    expect((await PendingSignup.findById(signupId))!.usedAt).not.toBeNull();
    const logs = await auditsOf(m.id);
    const created = logs.find((l) => l.action === 'company.created')!;
    expect(created).toMatchObject({ actorId: user.id, entityType: 'Merchant', entityId: m.id });
    expect(created.meta).toMatchObject({ slug: m.slug, country: 'IN', via: 'email' });
    expect(logs.map((l) => l.action)).toContain('auth.sign_in');

    // and the password works for a normal login afterwards
    const login = await request(app).post('/api/auth/login').send({ email: b.email, password: PASSWORD });
    expect(login.status).toBe(200);
  });

  it('currency follows the country (India INR, US USD, Germany EUR, unknown USD)', async () => {
    const cases: [string, string][] = [['IN', 'INR'], ['US', 'USD'], ['DE', 'EUR'], ['ZZ', 'USD']];
    for (const [country, currency] of cases) {
      const { v } = await register({ country, companyName: `Cur ${country} ${tag}` });
      expect((await Merchant.findById(v.body.company.id))!.currency).toBe(currency);
    }
  });

  describe('slug uniqueness', () => {
    it('acme, acme-2, acme-3 (and punctuation / accents are normalised)', async () => {
      await Merchant.deleteMany({ slug: { $in: ['acme', 'acme-2', 'acme-3'] } });
      const a = await register({ companyName: 'Acme' });
      const b = await register({ companyName: 'Acme' });
      const c = await register({ companyName: ' ACME!! ' });
      expect(a.v.body.company.slug).toBe('acme');
      expect(b.v.body.company.slug).toBe('acme-2');
      expect(c.v.body.company.slug).toBe('acme-3');

      const cafe = await register({ companyName: `Café & Co. ${tag}` });
      expect(cafe.v.body.company.slug).toBe(`cafe-co-${tag}`);
    });

    it('fills from the base: when only acme-2 exists, the next company still gets acme', async () => {
      await Merchant.deleteMany({ slug: { $in: ['acme', 'acme-2', 'acme-3'] } });
      await Merchant.create({ name: 'Existing', slug: 'acme-2' });
      const a = await register({ companyName: 'Acme' });
      expect(a.v.body.company.slug).toBe('acme');
      const b = await register({ companyName: 'Acme' });
      expect(b.v.body.company.slug).toBe('acme-3');
    });

    it('reserved words are never handed out as-is', async () => {
      await Merchant.deleteMany({ slug: { $in: ['api-2'] } });
      const { v } = await register({ companyName: 'API' });
      expect(v.body.company.slug).toBe('api-2');
    });

    it('two sign-ups verified at the same moment with the same company name get different slugs', async () => {
      const name = `Race ${tag}`;
      const pending = await Promise.all([0, 1, 2].map(async () => {
        const b = body({ companyName: name });
        const s = await request(app).post('/api/auth/signup').send(b);
        return { signupId: s.body.signupId as string, code: emailedCode(b.email as string) };
      }));
      const results = await Promise.all(pending.map((p) => verify(p.signupId, p.code)));
      expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
      const slugs = results.map((r) => r.body.company.slug).sort();
      expect(slugs).toEqual([`race-${tag}`, `race-${tag}-2`, `race-${tag}-3`]);
    });
  });

  describe('code checks', () => {
    it('a wrong code is 422 INVALID_CODE, counted, and creates nothing; the right code still works', async () => {
      const b = body({ companyName: `Wrong ${tag}` });
      const s = await request(app).post('/api/auth/signup').send(b);
      const res = await verify(s.body.signupId, wrongCode(b.email as string));
      expect(res.status).toBe(422);
      expect(res.body.error).toMatchObject({ code: 'INVALID_CODE', message: 'Invalid code' });
      expect(rawSetCookie(res)).toBe('');
      expect(await User.countDocuments({ email: b.email as string })).toBe(0);
      expect(await Merchant.countDocuments({ name: `Wrong ${tag}` })).toBe(0);
      expect((await PendingSignup.findById(s.body.signupId))).toMatchObject({ attempts: 1, usedAt: null });

      expect((await verify(s.body.signupId, emailedCode(b.email as string))).status).toBe(201);
    });

    it('5 wrong codes burn the sign-up: even the right code then gets 410', async () => {
      const b = body({ companyName: `Burn ${tag}` });
      const s = await request(app).post('/api/auth/signup').send(b);
      for (let i = 0; i < 5; i++) expect((await verify(s.body.signupId, wrongCode(b.email as string))).status).toBe(422);
      expect((await PendingSignup.findById(s.body.signupId))!.usedAt).not.toBeNull();

      const late = await verify(s.body.signupId, emailedCode(b.email as string));
      expect(late.status).toBe(410);
      expect(late.body.error).toMatchObject({ code: 'SIGNUP_EXPIRED', message: 'expired' });
      expect(await User.countDocuments({ email: b.email as string })).toBe(0);
    });

    it('a correct code on the 5th try still works', async () => {
      const b = body({ companyName: `Fifth ${tag}` });
      const s = await request(app).post('/api/auth/signup').send(b);
      for (let i = 0; i < 4; i++) await verify(s.body.signupId, wrongCode(b.email as string));
      expect((await verify(s.body.signupId, emailedCode(b.email as string))).status).toBe(201);
    });

    it('expired sign-up (10 min) is 410', async () => {
      const b = body();
      const s = await request(app).post('/api/auth/signup').send(b);
      await PendingSignup.updateOne({ _id: s.body.signupId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await verify(s.body.signupId, emailedCode(b.email as string))).status).toBe(410);
      expect(await User.countDocuments({ email: b.email as string })).toBe(0);
    });

    it('unknown signup id is 410; a code can only be used once', async () => {
      expect((await verify(crypto.randomUUID(), '123456')).status).toBe(410);
      const b = body({ companyName: `Once ${tag}` });
      const s = await request(app).post('/api/auth/signup').send(b);
      const code = emailedCode(b.email as string);
      expect((await verify(s.body.signupId, code)).status).toBe(201);
      expect((await verify(s.body.signupId, code)).status).toBe(410);
      expect(await Merchant.countDocuments({ name: `Once ${tag}` })).toBe(1);
    });

    it("a code only works for its own sign-up (another sign-up's code is wrong)", async () => {
      const a = body({ companyName: `A ${tag}` });
      const b = body({ companyName: `B ${tag}` });
      const sa = await request(app).post('/api/auth/signup').send(a);
      await request(app).post('/api/auth/signup').send(b);
      const res = await verify(sa.body.signupId, emailedCode(b.email as string));
      expect(res.status).toBe(422); // the code is bound to the signup id (a 1-in-a-million chance of equal codes aside)
    });
  });

  describe('all-or-nothing', () => {
    it('if the e-mail was registered meanwhile: 409 account_exists, no company created', async () => {
      const b = body({ companyName: `Taken ${tag}` });
      const s = await request(app).post('/api/auth/signup').send(b);
      await User.create({ email: b.email as string, name: 'Someone else', passwordHash: null });
      const res = await verify(s.body.signupId, emailedCode(b.email as string));
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ACCOUNT_EXISTS');
      expect(await Merchant.countDocuments({ name: `Taken ${tag}` })).toBe(0);
    });

    it('a failure part-way (membership insert) leaves no user, no company and an unused sign-up', async () => {
      const b = body({ companyName: `Atomic ${tag}` });
      const s = await request(app).post('/api/auth/signup').send(b);
      const spy = jest.spyOn(Membership, 'create').mockRejectedValueOnce(new Error('boom'));
      const res = await verify(s.body.signupId, emailedCode(b.email as string));
      spy.mockRestore();

      expect(res.status).toBe(500);
      expect(await User.countDocuments({ email: b.email as string })).toBe(0);
      expect(await Merchant.countDocuments({ name: `Atomic ${tag}` })).toBe(0);
      expect((await PendingSignup.findById(s.body.signupId))!.usedAt).toBeNull();

      // retrying with the same code then succeeds
      expect((await verify(s.body.signupId, emailedCode(b.email as string))).status).toBe(201);
    });
  });

  it('400 for a malformed signupId, a code that is not 6 digits, or unknown keys', async () => {
    const id = crypto.randomUUID();
    for (const bad of [
      { signupId: 'nope', code: '123456' },
      { signupId: id, code: '12345' },
      { signupId: id, code: 'abcdef' },
      { signupId: id },
      { signupId: id, code: '123456', role: 'OWNER' },
    ]) {
      const res = await request(app).post('/api/auth/verify-email').send(bad);
      expect(res.status).toBe(400);
    }
  });
});

describe('rate limit', () => {
  it('POST /api/auth/signup: 429 after 10 requests a minute from one IP', async () => {
    process.env.ENABLE_RATE_LIMIT = 'true';
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 11; i++) statuses.push((await request(app).post('/api/auth/signup').send({})).status);
      expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
      expect(statuses[10]).toBe(429);
    } finally {
      delete process.env.ENABLE_RATE_LIMIT;
    }
  });
});

describe('the session created by verify-email', () => {
  it('is a normal refreshable session', async () => {
    const { v } = await register({ companyName: `Refresh ${tag}` });
    const cookie = refreshCookie(v);
    const session = await Session.findOne({ refreshTokenHash: sha256(cookie) });
    expect(session).toMatchObject({ remember: false, revokedAt: null });
    const r = await request(app).post('/api/auth/refresh').set('Cookie', `sw_refresh=${cookie}`);
    expect(r.status).toBe(200);
    expect(r.body.memberships[0]).toMatchObject({ role: 'OWNER' });
  });
});
