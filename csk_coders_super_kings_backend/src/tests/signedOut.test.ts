import jwt from 'jsonwebtoken';
import request from 'supertest';
import app from '../app';
import { outbox } from '../lib/mailer';
import { purgeSessions } from '../worker/jobs/purgeSessions';
import { sha256 } from '../lib/auth';
import { withTenant } from '../lib/tenant';
import { AuditLog, Session } from '../models';
import { PASSWORD, cleanup, closeDb, createCompany, createUser, rawSetCookie, refreshCookie } from './helpers';

let company: Awaited<ReturnType<typeof createCompany>>;
const userIds: string[] = [];

const mk = async () => {
  const u = await createUser({ memberships: [{ merchantId: company.id, role: 'ADMIN' }] });
  userIds.push(u.id);
  return u;
};
const login = (email: string) => request(app).post('/api/auth/login').send({ email, password: PASSWORD });
const refresh = (cookie: string) => request(app).post('/api/auth/refresh').set('Cookie', `sw_refresh=${cookie}`);
const me = (accessToken: string) => request(app).get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`);
const sidOf = (accessToken: string) => (jwt.decode(accessToken) as jwt.JwtPayload).sid as string;
const audits = (actorId: string, action: string) =>
  withTenant(company.id, (db) => db.find(AuditLog, { actorId, action }));

beforeAll(async () => {
  company = await createCompany('signed-out');
});

afterAll(async () => {
  await cleanup([company.id], userIds);
  await closeDb();
});

describe('POST /api/auth/logout-all: the email', () => {
  it('sends one email with the time, the device that asked and a reset link', async () => {
    const user = await mk();
    const laptop = await login(user.email);
    await login(user.email);
    const before = outbox.filter((m) => m.to === user.email && m.subject.startsWith('You signed out')).length;
    const out = await request(app).post('/api/auth/logout-all').set('Authorization', `Bearer ${laptop.body.accessToken}`);
    expect(out.status).toBe(204);
    const sent = outbox.filter((m) => m.to === user.email && m.subject.startsWith('You signed out'));
    expect(sent).toHaveLength(before + 1);
    const mail = sent[sent.length - 1]!;
    expect(mail.subject).toBe('You signed out of SpendWise on all devices');
    expect(mail.text).toMatch(/on \d{1,2} \w{3} \d{4}, .* IST/);
    expect(mail.text).toContain('The request came from:');
    expect(mail.text).toContain('/forgot-password');
    expect(mail.text).toContain("If this wasn't you");
  });

  it('sends nothing when the request is refused (no token)', async () => {
    const count = outbox.length;
    expect((await request(app).post('/api/auth/logout-all')).status).toBe(401);
    expect(outbox).toHaveLength(count);
  });
});

describe('purgeSessions', () => {
  const DAY = 86_400_000;
  const make = (user: { id: string }, tag: string, over: Record<string, unknown>) =>
    Session.create({ userId: user.id, refreshTokenHash: `purge-${tag}-${Date.now()}-${Math.random()}`, ...over });

  it('removes sessions revoked or expired over 30 days ago and keeps the rest', async () => {
    const user = await mk();
    const now = new Date();
    const oldRevoked = await make(user, 'old-revoked', { revokedAt: new Date(now.getTime() - 31 * DAY) });
    const recentRevoked = await make(user, 'recent-revoked', { revokedAt: new Date(now.getTime() - 29 * DAY) });
    const oldIdle = await make(user, 'old-idle', { lastSeenAt: new Date(now.getTime() - 32 * DAY) });
    const recentIdle = await make(user, 'recent-idle', { lastSeenAt: new Date(now.getTime() - 20 * DAY) });
    const live = await make(user, 'live', { lastSeenAt: now });

    const out = await purgeSessions(now);
    expect(out.deleted).toBeGreaterThanOrEqual(2);
    const left = new Set((await Session.find({ userId: user.id }).select('_id')).map((x) => x.id));
    expect(left.has(oldRevoked.id)).toBe(false);
    expect(left.has(oldIdle.id)).toBe(false);
    for (const kept of [recentRevoked, recentIdle, live]) expect(left.has(kept.id)).toBe(true);
  });
});

describe('POST /api/auth/logout-all', () => {
  it('ends every session of the user, clears the cookie and audits it', async () => {
    const user = await mk();
    const laptop = await login(user.email);
    const phone = await login(user.email);

    const out = await request(app).post('/api/auth/logout-all').set('Authorization', `Bearer ${laptop.body.accessToken}`);
    expect(out.status).toBe(204);
    expect(rawSetCookie(out)).toMatch(/sw_refresh=;/);

    // both devices are signed out: access tokens and refresh cookies are dead
    expect((await me(laptop.body.accessToken)).status).toBe(401);
    expect((await me(phone.body.accessToken)).status).toBe(401);
    expect((await refresh(refreshCookie(laptop))).status).toBe(401);
    expect((await refresh(refreshCookie(phone))).status).toBe(401);
    expect(await Session.countDocuments({ userId: user.id, revokedAt: null })).toBe(0);

    const logs = await audits(user.id, 'auth.sign_out_all');
    expect(logs).toHaveLength(1);
    expect(logs[0].meta).toMatchObject({ sessionsEnded: 3 });
  });

  it("does not touch another person's sessions", async () => {
    const user = await mk();
    const other = await mk();
    const a = await login(user.email);
    const b = await login(other.email);
    await request(app).post('/api/auth/logout-all').set('Authorization', `Bearer ${a.body.accessToken}`);
    expect((await me(b.body.accessToken)).status).toBe(200);
  });

  it('401 without a token or with a session that already ended', async () => {
    expect((await request(app).post('/api/auth/logout-all')).status).toBe(401);
    const user = await mk();
    const res = await login(user.email);
    await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${res.body.accessToken}`);
    expect((await request(app).post('/api/auth/logout-all').set('Authorization', `Bearer ${res.body.accessToken}`)).status).toBe(401);
  });
});

describe('POST /api/auth/logout with a reason', () => {
  it('records the idle timeout in the audit log; manual is the default', async () => {
    const user = await mk();
    const idle = await login(user.email);
    const out = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${idle.body.accessToken}`)
      .set('Cookie', `sw_refresh=${refreshCookie(idle)}`)
      .send({ reason: 'idle' });
    expect(out.status).toBe(204);

    const manual = await login(user.email);
    await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${manual.body.accessToken}`);

    const logs = await audits(user.id, 'auth.sign_out');
    expect(logs).toHaveLength(2);
    const idleLog = logs.find((l) => (l.meta as { reason: string }).reason === 'idle')!;
    expect(idleLog.summary).toContain('30 minutes of no activity');
    expect(logs.some((l) => (l.meta as { reason: string }).reason === 'manual')).toBe(true);
  });

  it('works with an expired access token (cookie only) and 400 for an unknown reason', async () => {
    const user = await mk();
    const res = await login(user.email);
    const out = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', `sw_refresh=${refreshCookie(res)}`)
      .send({ reason: 'idle' });
    expect(out.status).toBe(204);
    expect((await Session.findById(sidOf(res.body.accessToken)))!.revokedAt).not.toBeNull();

    const bad = await request(app).post('/api/auth/logout').send({ reason: 'bogus' });
    expect(bad.status).toBe(400);
  });
});

describe('30 minutes of no activity', () => {
  const backdate = (accessToken: string, minutes: number) =>
    Session.updateOne({ _id: sidOf(accessToken) }, { $set: { lastSeenAt: new Date(Date.now() - minutes * 60 * 1000) } });

  it('ends the session even though the access token itself is still valid', async () => {
    const user = await mk();
    const res = await login(user.email);
    await backdate(res.body.accessToken, 31);

    expect((await me(res.body.accessToken)).status).toBe(401);
    expect((await Session.findById(sidOf(res.body.accessToken)))!.revokedAt).not.toBeNull();
    expect((await refresh(refreshCookie(res))).status).toBe(401);
  });

  it('a request inside the window counts as activity and moves the clock forward', async () => {
    const user = await mk();
    const res = await login(user.email);
    await backdate(res.body.accessToken, 29);

    expect((await me(res.body.accessToken)).status).toBe(200);
    const seen = (await Session.findById(sidOf(res.body.accessToken)))!.lastSeenAt.getTime();
    expect(Date.now() - seen).toBeLessThan(10_000);

    // so "Stay signed in" (refresh) still works afterwards
    expect((await refresh(refreshCookie(res))).status).toBe(200);
  });

  it('"Stay signed in" at minute 28 works, and the refreshed session starts a fresh window', async () => {
    const user = await mk();
    const res = await login(user.email);
    const cookie = refreshCookie(res);
    await Session.updateOne({ refreshTokenHash: sha256(cookie) }, { $set: { lastSeenAt: new Date(Date.now() - 28 * 60 * 1000) } });

    const stay = await refresh(cookie);
    expect(stay.status).toBe(200);
    expect((await me(stay.body.accessToken)).status).toBe(200);
  });
});
