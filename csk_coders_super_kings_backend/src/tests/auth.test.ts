import jwt from 'jsonwebtoken';
import request from 'supertest';
import app from '../app';
import { sha256 } from '../lib/auth';
import { withTenant } from '../lib/tenant';
import { AuditLog, LoginChallenge, Session, User } from '../models';
import { PASSWORD, bearer, cleanup, closeDb, createCompany, createUser, rawSetCookie, refreshCookie } from './helpers';

type Company = Awaited<ReturnType<typeof createCompany>>;
let companyA: Company;
let companyB: Company;
const userIds: string[] = [];

const newUser = async (opts: Parameters<typeof createUser>[0]) => {
  const u = await createUser(opts);
  userIds.push(u.id);
  return u;
};
const login = (email: string, password = PASSWORD, extra: object = {}, cookie = '') =>
  request(app).post('/api/auth/login').set('Cookie', cookie).send({ email, password, ...extra });
const refresh = (cookieValue: string) => request(app).post('/api/auth/refresh').set('Cookie', `sw_refresh=${cookieValue}`);
const audits = (merchantId: string, userId: string, action: string) =>
  withTenant(merchantId, (db) => db.find(AuditLog, { actorId: userId, action }));

beforeAll(async () => {
  companyA = await createCompany('auth-a');
  companyB = await createCompany('auth-b', true); // paused -> status PAUSED
});
afterAll(async () => {
  await cleanup([companyA.id, companyB.id], userIds);
  await closeDb();
});

describe('POST /api/auth/login', () => {
  it('signs in: access JWT {sub,sid}, user, memberships, httpOnly Secure SameSite=Strict 7-day cookie, audited', async () => {
    const user = await newUser({ memberships: [{ merchantId: companyA.id, role: 'FINANCE' }] });
    const res = await login(user.email.toUpperCase(), PASSWORD, { remember: true }); // email is case-insensitive

    expect(res.status).toBe(200);
    const claims = jwt.decode(res.body.accessToken) as jwt.JwtPayload;
    expect(claims.sub).toBe(user.id);
    expect(claims.sid).toEqual(expect.any(String));
    expect(claims.exp! - claims.iat!).toBe(900);
    expect(res.body.user).toMatchObject({ id: user.id, email: user.email, twoFactorOn: false });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|totpSecret|\$2[aby]\$/);
    expect(res.body.memberships).toEqual([
      { merchantId: companyA.id, slug: companyA.slug, name: companyA.name, logoUrl: null, role: 'FINANCE', status: 'ACTIVE' },
    ]);

    const cookie = rawSetCookie(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Max-Age=604800/);
    expect(cookie).toMatch(/Path=\/api\/auth/);

    // 64 random bytes -> 86 base64url chars; only the hash is stored, and it's tied to the JWT's session
    const raw = refreshCookie(res);
    expect(raw).toHaveLength(86);
    const session = await Session.findById(claims.sid);
    expect(session).toMatchObject({ userId: user.id, refreshTokenHash: sha256(raw), revokedAt: null, remember: true });
    expect(session!.refreshTokenHash).not.toBe(raw);

    const [log] = await audits(companyA.id, user.id, 'auth.sign_in');
    expect(log).toMatchObject({ entityType: 'Session', entityId: claims.sid });
  });

  it('remember=false gives a session cookie (no Max-Age / Expires)', async () => {
    const user = await newUser({});
    const res = await login(user.email, PASSWORD, { remember: false });
    expect(res.status).toBe(200);
    expect(rawSetCookie(res)).not.toMatch(/Max-Age|Expires/i);
    expect(rawSetCookie(res)).toMatch(/HttpOnly/i);
  });

  it('memberships only list this user\'s companies (and flag a paused one)', async () => {
    const a = await newUser({ memberships: [{ merchantId: companyA.id, role: 'OWNER' }] });
    const b = await newUser({ memberships: [{ merchantId: companyA.id, role: 'VIEWER' }, { merchantId: companyB.id, role: 'ADMIN' }] });
    const outsider = await newUser({});

    const ra = await login(a.email);
    expect(ra.body.memberships.map((m: { merchantId: string }) => m.merchantId)).toEqual([companyA.id]);

    const rb = await login(b.email);
    expect(rb.body.memberships).toEqual([
      expect.objectContaining({ merchantId: companyA.id, role: 'VIEWER', status: 'ACTIVE' }),
      expect.objectContaining({ merchantId: companyB.id, role: 'ADMIN', status: 'PAUSED' }),
    ]);

    const ro = await login(outsider.email);
    expect(ro.body.memberships).toEqual([]);
  });

  it('wrong password and unknown email give the same generic 401', async () => {
    const user = await newUser({});
    const wrong = await login(user.email, 'nope');
    const unknown = await login('ghost@test.example', PASSWORD);
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(rawSetCookie(wrong)).toBe('');
  });

  it('400 with field errors on bad input (and unknown keys)', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'bad', password: '' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(['email', 'password']));
    expect((await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'x', admin: true })).status).toBe(400);
  });

  it('disabled accounts cannot sign in', async () => {
    const user = await newUser({});
    await User.updateOne({ _id: user.id }, { $set: { isActive: false } });
    expect((await login(user.email)).status).toBe(401);
  });
});

describe('lockout after 5 wrong passwords', () => {
  it('counts failures, locks for 15 min (429 "Too many tries", even for the right password), then unlocks', async () => {
    const user = await newUser({});

    for (let i = 1; i <= 5; i++) {
      const res = await login(user.email, `wrong-${i}`);
      expect(res.status).toBe(401);
      expect((await User.findById(user.id))!.failedLogins).toBe(i);
    }
    const locked = (await User.findById(user.id))!.lockedUntil!;
    const ms = locked.getTime() - Date.now();
    expect(ms).toBeGreaterThan(14 * 60 * 1000);
    expect(ms).toBeLessThanOrEqual(15 * 60 * 1000);

    const blockedRight = await login(user.email, PASSWORD);
    expect(blockedRight.status).toBe(429);
    expect(blockedRight.body.error).toMatchObject({ code: 'RATE_LIMITED', message: 'Too many tries' });
    expect(rawSetCookie(blockedRight)).toBe('');
    expect((await login(user.email, 'wrong')).status).toBe(429);

    // lock expires -> the right password works and the counters reset
    await User.updateOne({ _id: user.id }, { $set: { lockedUntil: new Date(Date.now() - 1000) } });
    const ok = await login(user.email, PASSWORD);
    expect(ok.status).toBe(200);
    expect(await User.findById(user.id)).toMatchObject({ failedLogins: 0, lockedUntil: null });
  });

  it('a successful sign-in resets earlier failures', async () => {
    const user = await newUser({});
    await login(user.email, 'x');
    await login(user.email, 'x');
    expect((await User.findById(user.id))!.failedLogins).toBe(2);
    expect((await login(user.email)).status).toBe(200);
    expect((await User.findById(user.id))!.failedLogins).toBe(0);
  });

  it('after an expired lock, failures start again from 1', async () => {
    const user = await newUser({});
    await User.updateOne({ _id: user.id }, { $set: { failedLogins: 5, lockedUntil: new Date(Date.now() - 1000) } });
    expect((await login(user.email, 'wrong')).status).toBe(401);
    expect(await User.findById(user.id)).toMatchObject({ failedLogins: 1, lockedUntil: null });
  });
});

describe('login rate limit', () => {
  it('429 after 10 requests per minute from one IP', async () => {
    process.env.ENABLE_RATE_LIMIT = 'true';
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 11; i++) statuses.push((await request(app).post('/api/auth/login').send({})).status);
      expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
      expect(statuses[10]).toBe(429);
    } finally {
      delete process.env.ENABLE_RATE_LIMIT;
    }
  });
});

describe('two-factor challenge', () => {
  it('requires2fa on an untrusted device: challenge (5 min), no tokens, no cookie, no session', async () => {
    const user = await newUser({ twoFactorOn: true });
    const res = await login(user.email);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ requires2fa: true, challengeId: expect.any(String) });
    expect(rawSetCookie(res)).toBe('');

    const challenge = await LoginChallenge.findById(res.body.challengeId);
    expect(challenge).toMatchObject({ userId: user.id, usedAt: null });
    const ttl = challenge!.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(4 * 60 * 1000);
    expect(ttl).toBeLessThanOrEqual(5 * 60 * 1000);
  });

  it('skips 2FA on a device whose session is trusted', async () => {
    const user = await newUser({ twoFactorOn: true });
    const first = await login(user.email); // challenge
    expect(first.body.requires2fa).toBe(true);

    // simulate a completed 2FA step on a device: a live session trusted for 30 days
    const trustedUntil = new Date(Date.now() + 30 * 24 * 3600 * 1000);
    const raw = 'trusted-device-token-' + 'x'.repeat(40);
    await Session.create({ userId: user.id, refreshTokenHash: sha256(raw), trusted2faUntil: trustedUntil });

    const res = await login(user.email, PASSWORD, {}, `sw_refresh=${raw}`);
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    const created = await Session.findOne({ refreshTokenHash: sha256(refreshCookie(res)) });
    expect(created!.trusted2faUntil!.getTime()).toBe(trustedUntil.getTime());

    // someone else's trusted device does not help, and neither does an expired trust
    const other = await newUser({ twoFactorOn: true });
    expect((await login(other.email, PASSWORD, {}, `sw_refresh=${raw}`)).body.requires2fa).toBe(true);
    await Session.updateOne({ refreshTokenHash: sha256(raw) }, { $set: { trusted2faUntil: new Date(Date.now() - 1000) } });
    expect((await login(user.email, PASSWORD, {}, `sw_refresh=${raw}`)).body.requires2fa).toBe(true);
  });
});

describe('POST /api/auth/refresh', () => {
  it('rotates: new cookie + token, old session revoked, user and memberships returned', async () => {
    const user = await newUser({ memberships: [{ merchantId: companyA.id, role: 'APP_OWNER' }] });
    const first = await login(user.email, PASSWORD, { remember: true });
    const oldCookie = refreshCookie(first);

    const res = await refresh(oldCookie);
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.user.id).toBe(user.id);
    expect(res.body.memberships).toHaveLength(1);

    const newCookie = refreshCookie(res);
    expect(newCookie).toHaveLength(86);
    expect(newCookie).not.toBe(oldCookie);
    expect(rawSetCookie(res)).toMatch(/Max-Age=604800/); // remember is carried over

    const oldSession = await Session.findOne({ refreshTokenHash: sha256(oldCookie) });
    const newSession = await Session.findOne({ refreshTokenHash: sha256(newCookie) });
    expect(oldSession!.revokedAt).not.toBeNull();
    expect(newSession!.revokedAt).toBeNull();
    expect(newSession!.deviceLabel).toBe(oldSession!.deviceLabel);

    // the new access token works
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${res.body.accessToken}`)).status).toBe(200);
    // chain continues
    expect((await refresh(newCookie)).status).toBe(200);
  });

  it('reuse of a rotated token is rejected and revokes EVERY session of that user', async () => {
    const user = await newUser({});
    const laptop = await login(user.email);
    const phone = await login(user.email);

    const rotated = await refresh(refreshCookie(laptop));
    expect(rotated.status).toBe(200);

    const reuse = await refresh(refreshCookie(laptop)); // attacker replays the old token
    expect(reuse.status).toBe(401);

    expect(await Session.countDocuments({ userId: user.id, revokedAt: null })).toBe(0);
    expect((await refresh(refreshCookie(rotated))).status).toBe(401); // legit rotated token is dead too
    expect((await refresh(refreshCookie(phone))).status).toBe(401); // other devices as well
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${rotated.body.accessToken}`);
    expect(me.status).toBe(401); // and their access tokens stop working immediately
  });

  it("one user's reuse does not touch another user's sessions", async () => {
    const victim = await newUser({});
    const bystander = await newUser({});
    const v = await login(victim.email);
    const b = await login(bystander.email);
    await refresh(refreshCookie(v));
    await refresh(refreshCookie(v)); // reuse
    expect((await refresh(refreshCookie(b))).status).toBe(200);
  });

  it('rejects a session idle for more than 30 minutes (and revokes it)', async () => {
    const user = await newUser({});
    const res = await login(user.email);
    const cookie = refreshCookie(res);
    await Session.updateOne({ refreshTokenHash: sha256(cookie) }, { $set: { lastSeenAt: new Date(Date.now() - 31 * 60 * 1000) } });

    expect((await refresh(cookie)).status).toBe(401);
    const s = await Session.findOne({ refreshTokenHash: sha256(cookie) });
    expect(s!.revokedAt).not.toBeNull();
  });

  it('refreshing within the idle window is fine', async () => {
    const user = await newUser({});
    const cookie = refreshCookie(await login(user.email));
    await Session.updateOne({ refreshTokenHash: sha256(cookie) }, { $set: { lastSeenAt: new Date(Date.now() - 29 * 60 * 1000) } });
    expect((await refresh(cookie)).status).toBe(200);
  });

  it('401 with no cookie or an unknown token (and no cookie is set)', async () => {
    const none = await request(app).post('/api/auth/refresh');
    expect(none.status).toBe(401);
    const bad = await refresh('x'.repeat(86));
    expect(bad.status).toBe(401);
    expect(rawSetCookie(bad)).toBe('');
  });

  it('two simultaneous refreshes with the same token: one wins, the other is treated as reuse', async () => {
    const user = await newUser({});
    const cookie = refreshCookie(await login(user.email));
    const [a, b] = await Promise.all([refresh(cookie), refresh(cookie)]);
    expect([a.status, b.status].sort()).toEqual([200, 401]);
    expect(await Session.countDocuments({ userId: user.id, revokedAt: null })).toBe(0);
  });
});

describe('POST /api/auth/logout', () => {
  it('revokes the current session, clears the cookie, audits sign_out', async () => {
    const user = await newUser({ memberships: [{ merchantId: companyA.id, role: 'ADMIN' }] });
    const res = await login(user.email);
    const cookie = refreshCookie(res);
    const sid = (jwt.decode(res.body.accessToken) as jwt.JwtPayload).sid;

    const out = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${res.body.accessToken}`).set('Cookie', `sw_refresh=${cookie}`);
    expect(out.status).toBe(204);
    expect(rawSetCookie(out)).toMatch(/sw_refresh=;/); // cleared
    expect(rawSetCookie(out)).toMatch(/Expires=Thu, 01 Jan 1970/);

    expect((await Session.findById(sid))!.revokedAt).not.toBeNull();
    expect((await refresh(cookie)).status).toBe(401);
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${res.body.accessToken}`);
    expect(me.status).toBe(401); // the access token dies with the session

    const logs = await audits(companyA.id, user.id, 'auth.sign_out');
    expect(logs).toHaveLength(1);
    expect(logs[0].entityId).toBe(sid);
  });

  it('works with only the cookie (access token already expired); other sessions stay signed in', async () => {
    const user = await newUser({});
    const laptop = await login(user.email);
    const phone = await login(user.email);
    const out = await request(app).post('/api/auth/logout').set('Cookie', `sw_refresh=${refreshCookie(laptop)}`);
    expect(out.status).toBe(204);
    const laptopSession = await Session.findOne({ refreshTokenHash: sha256(refreshCookie(laptop)) });
    expect(laptopSession!.revokedAt).not.toBeNull();
    // the other device is unaffected (checked before replaying the dead token, which would be treated as reuse)
    expect((await refresh(refreshCookie(phone))).status).toBe(200);
    expect((await refresh(refreshCookie(laptop))).status).toBe(401);
  });

  it('is idempotent: 204 and a cleared cookie even when nobody is signed in', async () => {
    const out = await request(app).post('/api/auth/logout');
    expect(out.status).toBe(204);
    expect(rawSetCookie(out)).toMatch(/sw_refresh=;/);
  });
});

describe('GET /api/auth/me', () => {
  it('200 for the signed-in user; 401 without or with a tampered token', async () => {
    const user = await newUser({ memberships: [{ merchantId: companyA.id, role: 'VIEWER' }] });
    const res = await request(app).get('/api/auth/me').set('Authorization', bearer(user));
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(user.id);
    expect(res.body.memberships).toHaveLength(1);
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Authorization', `${bearer(user)}x`)).status).toBe(401);
  });
});

describe('unknown routes', () => {
  it('404 in the standard error shape', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: expect.any(String) } });
  });
});
