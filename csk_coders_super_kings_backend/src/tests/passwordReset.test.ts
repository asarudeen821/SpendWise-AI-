import request from 'supertest';
import app from '../app';
import { outbox } from '../lib/mailer';
import { PasswordReset, User } from '../models';
import { PASSWORD, bearer, closeDb, createUser } from './helpers';

const users: User[] = [];
const NEW_PASSWORD = 'Brand-new-9';

const mk = async () => {
  const u = await createUser();
  users.push(u);
  return u;
};
const mailsTo = (email: string) => outbox.filter((m) => m.to === email);
const tokenFrom = (email: string) => {
  const mail = [...mailsTo(email)].reverse().find((m) => m.subject.startsWith('Reset'))!;
  return /token=([\w-]+)/.exec(mail.text)![1];
};

afterAll(async () => {
  await User.deleteMany({ _id: { $in: users.map((u) => u.id) } });
  await closeDb();
});

describe('POST /api/auth/forgot', () => {
  it('emails a link to a real account and answers 200', async () => {
    const u = await mk();
    const res = await request(app).post('/api/auth/forgot').send({ email: u.email });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    const mail = mailsTo(u.email).find((m) => m.subject.startsWith('Reset'))!;
    expect(mail.text).toContain('/forgot-password?token=');
    expect(mail.text).toContain('30 minutes');
  });

  it('answers exactly the same for an unknown email and sends nothing', async () => {
    const email = `nobody-${Date.now()}@example.com`;
    const res = await request(app).post('/api/auth/forgot').send({ email });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(mailsTo(email)).toHaveLength(0);
  });

  it('does not send a second link within 60 seconds, and 400 for a malformed email', async () => {
    const u = await mk();
    await request(app).post('/api/auth/forgot').send({ email: u.email });
    const again = await request(app).post('/api/auth/forgot').send({ email: u.email });
    expect(again.status).toBe(200);
    expect(mailsTo(u.email).filter((m) => m.subject.startsWith('Reset'))).toHaveLength(1);

    const bad = await request(app).post('/api/auth/forgot').send({ email: 'nope' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.email).toBeDefined();
  });
});

describe('POST /api/auth/forgot: 3 an hour per email', () => {
  const withLimits = async (fn: () => Promise<void>) => {
    process.env.ENABLE_RATE_LIMIT = 'true';
    try {
      await fn();
    } finally {
      delete process.env.ENABLE_RATE_LIMIT;
    }
  };

  it('the 4th request is 429 RATE_LIMITED, for an account and for an unknown email alike', async () => {
    await withLimits(async () => {
      const u = await mk();
      const unknown = `nobody-${Date.now()}@example.com`;
      for (const email of [u.email, unknown]) {
        for (let i = 0; i < 3; i++) expect((await request(app).post('/api/auth/forgot').send({ email })).status).toBe(200);
      }
      const real = await request(app).post('/api/auth/forgot').send({ email: u.email });
      const none = await request(app).post('/api/auth/forgot').send({ email: unknown });
      for (const res of [real, none]) {
        expect(res.status).toBe(429);
        expect(res.body.error.code).toBe('RATE_LIMITED');
      }
      // the answer is the same whether or not the email exists
      expect(real.body).toEqual(none.body);
      // a different email is not affected, and the case of the address does not matter
      expect((await request(app).post('/api/auth/forgot').send({ email: `other-${Date.now()}@example.com` })).status).toBe(200);
      expect((await request(app).post('/api/auth/forgot').send({ email: u.email.toUpperCase() })).status).toBe(429);
    });
  });
});

describe('POST /api/auth/reset', () => {
  it('sets the new password, signs out other devices, and the link works only once', async () => {
    const u = await mk();
    const oldToken = bearer(u);
    await request(app).post('/api/auth/forgot').send({ email: u.email });
    const token = tokenFrom(u.email);

    const res = await request(app).post('/api/auth/reset').send({ token, password: NEW_PASSWORD });
    expect(res.status).toBe(200);

    // other devices are signed out
    expect((await request(app).get('/api/auth/me').set('Authorization', oldToken)).status).toBe(401);
    // old password is dead, new one works
    expect((await request(app).post('/api/auth/login').send({ email: u.email, password: PASSWORD })).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: u.email, password: NEW_PASSWORD })).status).toBe(200);
    // "password changed" notice
    expect(mailsTo(u.email).some((m) => m.subject.includes('was changed'))).toBe(true);

    const reuse = await request(app).post('/api/auth/reset').send({ token, password: 'Another-pass-1' });
    expect(reuse.status).toBe(422);
    expect(reuse.body.error.code).toBe('RESET_LINK_INVALID');
    expect(reuse.body.error.message).toBe('That link has expired. Send a new one.');
  });

  it('an expired or unknown link is 422 RESET_LINK_INVALID', async () => {
    const u = await mk();
    await request(app).post('/api/auth/forgot').send({ email: u.email });
    const token = tokenFrom(u.email);
    await PasswordReset.updateMany({ userId: u.id }, { $set: { expiresAt: new Date(Date.now() - 60_000) } });
    const expired = await request(app).post('/api/auth/reset').send({ token, password: NEW_PASSWORD });
    expect(expired.status).toBe(422);
    expect(expired.body.error.code).toBe('RESET_LINK_INVALID');

    const unknown = await request(app).post('/api/auth/reset').send({ token: 'z'.repeat(43), password: NEW_PASSWORD });
    expect(unknown.status).toBe(422);
  });

  it('a newer link replaces the older one', async () => {
    const u = await mk();
    await request(app).post('/api/auth/forgot').send({ email: u.email });
    const first = tokenFrom(u.email);
    await PasswordReset.collection.updateMany({ userId: u.id }, { $set: { createdAt: new Date(Date.now() - 2 * 60_000) } });
    await request(app).post('/api/auth/forgot').send({ email: u.email });
    const second = tokenFrom(u.email);
    expect(second).not.toBe(first);
    expect((await request(app).post('/api/auth/reset').send({ token: first, password: NEW_PASSWORD })).status).toBe(422);
    expect((await request(app).post('/api/auth/reset').send({ token: second, password: NEW_PASSWORD })).status).toBe(200);
  });

  it('400 for a weak password or one equal to the email, and the link still works afterwards', async () => {
    const u = await mk();
    await request(app).post('/api/auth/forgot').send({ email: u.email });
    const token = tokenFrom(u.email);

    const weak = await request(app).post('/api/auth/reset').send({ token, password: 'short' });
    expect(weak.status).toBe(400);
    expect(weak.body.error.fields.password).toBeDefined();
    const noDigit = await request(app).post('/api/auth/reset').send({ token, password: 'longenoughbutnodigit' });
    expect(noDigit.status).toBe(400);
    const sameAsEmail = await request(app).post('/api/auth/reset').send({ token, password: u.email });
    expect(sameAsEmail.status).toBe(400);

    expect((await request(app).post('/api/auth/reset').send({ token, password: NEW_PASSWORD })).status).toBe(200);
  });

  it('clears a lockout so the person can sign in straight away', async () => {
    const u = await mk();
    await User.updateOne({ _id: u.id }, { $set: { failedLogins: 5, lockedUntil: new Date(Date.now() + 3_600_000) } });
    await request(app).post('/api/auth/forgot').send({ email: u.email });
    await request(app).post('/api/auth/reset').send({ token: tokenFrom(u.email), password: NEW_PASSWORD });
    const login = await request(app).post('/api/auth/login').send({ email: u.email, password: NEW_PASSWORD });
    expect(login.status).toBe(200);
  });
});
