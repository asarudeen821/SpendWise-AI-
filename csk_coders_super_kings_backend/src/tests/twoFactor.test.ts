import request from 'supertest';
import app from '../app';
import { sha256 } from '../lib/auth';
import { withTenant } from '../lib/tenant';
import { regenerateBackupCodes } from '../services/auth.service';
import { AuditLog, BackupCode, LoginChallenge, Notification, Session, User } from '../models';
import {
  PASSWORD, cleanup, closeDb, createCompany, createUser, rawSetCookie, refreshCookie, totpCode,
} from './helpers';

let company: Awaited<ReturnType<typeof createCompany>>;
const userIds: string[] = [];
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';
const FIREFOX_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:127.0) Gecko/20100101 Firefox/127.0';

const newUser = async () => {
  const u = await createUser({ totp: true, memberships: [{ merchantId: company.id, role: 'FINANCE' }] });
  userIds.push(u.id);
  return u;
};

/** Password step -> challengeId. */
async function challengeFor(user: User, extra: object = {}, ua = CHROME_WIN) {
  const res = await request(app).post('/api/auth/login').set('User-Agent', ua).send({ email: user.email, password: PASSWORD, ...extra });
  expect(res.body.requires2fa).toBe(true);
  return res.body.challengeId as string;
}
const verify = (body: object, ua = CHROME_WIN) => request(app).post('/api/auth/2fa/verify').set('User-Agent', ua).send(body);
const auditsFor = (user: User) => withTenant(company.id, (db) => db.find(AuditLog, { actorId: user.id }).sort({ createdAt: 1 }));

beforeAll(async () => {
  company = await createCompany('2fa');
});
afterAll(async () => {
  await cleanup([company.id], userIds);
  await closeDb();
});

describe('POST /api/auth/2fa/verify: TOTP', () => {
  it('a valid code completes the sign-in: tokens, cookie, memberships, challenge used, audited', async () => {
    const user = await newUser();
    const challengeId = await challengeFor(user, { remember: true });

    const res = await verify({ challengeId, code: totpCode(user) });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({ id: user.id, twoFactorOn: true });
    expect(JSON.stringify(res.body)).not.toMatch(/totpSecret|passwordHash/);
    expect(res.body.memberships).toEqual([
      expect.objectContaining({ merchantId: company.id, role: 'FINANCE', status: 'ACTIVE' }),
    ]);

    const cookie = rawSetCookie(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Max-Age=604800/); // "remember" came from the password step

    const challenge = await LoginChallenge.findById(challengeId);
    expect(challenge!.usedAt).not.toBeNull();
    const session = await Session.findOne({ refreshTokenHash: sha256(refreshCookie(res)) });
    expect(session).toMatchObject({ userId: user.id, revokedAt: null, trusted2faUntil: null, remember: true });

    // the new access token really works
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${res.body.accessToken}`)).status).toBe(200);

    const actions = (await auditsFor(user)).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['auth.sign_in', 'auth.2fa_passed']));
  });

  it('the challenge is single use (a second verify gets 410)', async () => {
    const user = await newUser();
    const challengeId = await challengeFor(user);
    expect((await verify({ challengeId, code: totpCode(user) })).status).toBe(200);
    const again = await verify({ challengeId, code: totpCode(user, 30) });
    expect(again.status).toBe(410);
    expect(again.body.error).toMatchObject({ code: 'CHALLENGE_EXPIRED', message: 'expired' });
    expect(await Session.countDocuments({ userId: user.id, revokedAt: null })).toBe(2); // the test-helper session + one sign-in
  });

  it('accepts one 30-second step either side, but not two', async () => {
    const past = await newUser();
    expect((await verify({ challengeId: await challengeFor(past), code: totpCode(past, -30) })).status).toBe(200);
    const future = await newUser();
    expect((await verify({ challengeId: await challengeFor(future), code: totpCode(future, 30) })).status).toBe(200);
    const tooOld = await newUser();
    const res = await verify({ challengeId: await challengeFor(tooOld), code: totpCode(tooOld, -90) });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CODE');
  });

  it('a TOTP code cannot be replayed on a new challenge', async () => {
    const user = await newUser();
    const code = totpCode(user);
    expect((await verify({ challengeId: await challengeFor(user), code })).status).toBe(200);
    expect((await verify({ challengeId: await challengeFor(user), code })).status).toBe(401);
  });

  it('a wrong code is 401 with no tokens, no cookie and no new session', async () => {
    const user = await newUser();
    const challengeId = await challengeFor(user);
    const res = await verify({ challengeId, code: '000000' === totpCode(user) ? '111111' : '000000' });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({ code: 'INVALID_CODE', message: 'Invalid code' });
    expect(rawSetCookie(res)).toBe('');
    expect(res.body.accessToken).toBeUndefined();
    expect((await LoginChallenge.findById(challengeId))).toMatchObject({ attempts: 1, usedAt: null });
  });

  it('5 wrong codes burn the challenge: even the right code then gets 410', async () => {
    const user = await newUser();
    const challengeId = await challengeFor(user);
    const good = totpCode(user);
    const wrong = good === '123456' ? '654321' : '123456';

    for (let i = 1; i <= 5; i++) expect((await verify({ challengeId, code: wrong })).status).toBe(401);
    expect((await LoginChallenge.findById(challengeId))!.usedAt).not.toBeNull();

    const late = await verify({ challengeId, code: good });
    expect(late.status).toBe(410);
    expect(await Session.countDocuments({ userId: user.id, userAgent: CHROME_WIN })).toBe(0);
    // a fresh password step still works, and its challenge is unaffected by the burned one
    expect((await verify({ challengeId: await challengeFor(user), code: totpCode(user, 30) })).status).toBe(200);
  });

  it('a correct code on the 5th attempt still succeeds', async () => {
    const user = await newUser();
    const challengeId = await challengeFor(user);
    for (let i = 1; i <= 4; i++) await verify({ challengeId, code: '000000' === totpCode(user) ? '111111' : '000000' });
    expect((await verify({ challengeId, code: totpCode(user) })).status).toBe(200);
  });
});

describe('challenge must exist, be unused and unexpired -> 410 "expired"', () => {
  it('expired challenge', async () => {
    const user = await newUser();
    const challengeId = await challengeFor(user);
    await LoginChallenge.updateOne({ _id: challengeId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await verify({ challengeId, code: totpCode(user) });
    expect(res.status).toBe(410);
    expect(res.body.error).toMatchObject({ code: 'CHALLENGE_EXPIRED', message: 'expired' });
    expect(rawSetCookie(res)).toBe('');
  });

  it('a challenge that is about to expire still works (5 min TTL)', async () => {
    const user = await newUser();
    const challengeId = await challengeFor(user);
    await LoginChallenge.updateOne({ _id: challengeId }, { $set: { expiresAt: new Date(Date.now() + 5000) } });
    expect((await verify({ challengeId, code: totpCode(user) })).status).toBe(200);
  });

  it('unknown challenge id', async () => {
    const res = await verify({ challengeId: '00000000-0000-4000-8000-000000000000', code: '123456' });
    expect(res.status).toBe(410);
  });

  it('using a challenge with someone else\'s code does not work (code is checked against the challenge owner)', async () => {
    const owner = await newUser();
    const other = await newUser();
    const res = await verify({ challengeId: await challengeFor(owner), code: totpCode(other) });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/2fa/verify: backup codes', () => {
  it('works once only', async () => {
    const user = await newUser();
    const [first, second] = await regenerateBackupCodes(user.id);

    const ok = await verify({ challengeId: await challengeFor(user), backupCode: first });
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toEqual(expect.any(String));
    expect((await auditsFor(user)).find((l) => l.action === 'auth.2fa_passed')!.meta).toMatchObject({ method: 'backup_code' });

    const reuse = await verify({ challengeId: await challengeFor(user), backupCode: first });
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('INVALID_CODE');
    expect(rawSetCookie(reuse)).toBe('');

    // other codes are unaffected
    expect((await verify({ challengeId: await challengeFor(user), backupCode: second })).status).toBe(200);
    expect(await BackupCode.countDocuments({ userId: user.id, usedAt: null })).toBe(8);
  });

  it('stores only bcrypt hashes, and tolerates case / dashes / spaces when typed', async () => {
    const user = await newUser();
    const [code] = await regenerateBackupCodes(user.id);
    const rows = await BackupCode.find({ userId: user.id });
    expect(rows).toHaveLength(10);
    expect(rows.every((r) => /^\$2[aby]\$\d\d\$/.test(r.codeHash))).toBe(true);
    expect(rows.some((r) => r.codeHash.includes(code.replace('-', '')))).toBe(false);

    const typed = ` ${code.toUpperCase().replace('-', ' ')} `;
    expect((await verify({ challengeId: await challengeFor(user), backupCode: typed })).status).toBe(200);
  });

  it('wrong backup code counts toward burning the challenge', async () => {
    const user = await newUser();
    await regenerateBackupCodes(user.id);
    const challengeId = await challengeFor(user);
    for (let i = 0; i < 5; i++) expect((await verify({ challengeId, backupCode: 'aaaaa-bbbbb' })).status).toBe(401);
    expect((await verify({ challengeId, backupCode: 'aaaaa-bbbbb' })).status).toBe(410);
  });

  it('regenerating replaces the old codes', async () => {
    const user = await newUser();
    const [old] = await regenerateBackupCodes(user.id);
    await regenerateBackupCodes(user.id);
    expect((await verify({ challengeId: await challengeFor(user), backupCode: old })).status).toBe(401);
    expect(await BackupCode.countDocuments({ userId: user.id })).toBe(10);
  });

  it('two simultaneous uses of the same backup code: only one signs in', async () => {
    const user = await newUser();
    const [code] = await regenerateBackupCodes(user.id);
    const [c1, c2] = [await challengeFor(user), await challengeFor(user)];
    const [a, b] = await Promise.all([verify({ challengeId: c1, backupCode: code }), verify({ challengeId: c2, backupCode: code })]);
    expect([a.status, b.status].sort()).toEqual([200, 401]);
  });
});

describe('trustDevice', () => {
  it('trustDevice=true: session trusted for 30 days, and the next password sign-in from that device skips 2FA', async () => {
    const user = await newUser();
    const res = await verify({ challengeId: await challengeFor(user), code: totpCode(user), trustDevice: true });
    expect(res.status).toBe(200);

    const cookie = refreshCookie(res);
    const session = await Session.findOne({ refreshTokenHash: sha256(cookie) });
    const days = (session!.trusted2faUntil!.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.99);
    expect(days).toBeLessThanOrEqual(30);

    const next = await request(app).post('/api/auth/login').set('Cookie', `sw_refresh=${cookie}`).set('User-Agent', CHROME_WIN)
      .send({ email: user.email, password: PASSWORD });
    expect(next.status).toBe(200);
    expect(next.body.requires2fa).toBeUndefined();
    expect(next.body.accessToken).toEqual(expect.any(String));

    // a device without the trusted cookie is still challenged
    const other = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });
    expect(other.body.requires2fa).toBe(true);
  });

  it('trustDevice=false (default): device is not trusted', async () => {
    const user = await newUser();
    const res = await verify({ challengeId: await challengeFor(user), code: totpCode(user) });
    const s = await Session.findOne({ refreshTokenHash: sha256(refreshCookie(res)) });
    expect(s!.trusted2faUntil).toBeNull();
    const next = await request(app).post('/api/auth/login').set('Cookie', `sw_refresh=${refreshCookie(res)}`)
      .send({ email: user.email, password: PASSWORD });
    expect(next.body.requires2fa).toBe(true);
  });

  it('trust survives refresh rotation', async () => {
    const user = await newUser();
    const res = await verify({ challengeId: await challengeFor(user), code: totpCode(user), trustDevice: true });
    const rotated = await request(app).post('/api/auth/refresh').set('Cookie', `sw_refresh=${refreshCookie(res)}`);
    const s = await Session.findOne({ refreshTokenHash: sha256(refreshCookie(rotated)) });
    expect(s!.trusted2faUntil).not.toBeNull();
  });
});

describe('new device detection', () => {
  it('first sign-in from a user agent: audit auth.new_device + a notification for the user', async () => {
    const user = await newUser();
    const res = await verify({ challengeId: await challengeFor(user, {}, FIREFOX_MAC), code: totpCode(user) }, FIREFOX_MAC);
    expect(res.status).toBe(200);

    const logs = await auditsFor(user);
    const nd = logs.find((l) => l.action === 'auth.new_device');
    expect(nd).toBeDefined();
    expect(nd!.meta).toMatchObject({ deviceLabel: 'Firefox on macOS' });

    const notes = await withTenant(company.id, (db) => db.find(Notification, { userId: user.id }));
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ type: 'security.new_device', title: 'New device signed in', readAt: null, link: '/settings/security' });
    expect(notes[0].body).toContain('Firefox on macOS');
  });

  it('the same user agent again is not a new device (no audit, no notification)', async () => {
    const user = await newUser();
    await verify({ challengeId: await challengeFor(user, {}, FIREFOX_MAC), code: totpCode(user) }, FIREFOX_MAC);
    const [code] = await regenerateBackupCodes(user.id);
    const again = await verify({ challengeId: await challengeFor(user, {}, FIREFOX_MAC), backupCode: code }, FIREFOX_MAC);
    expect(again.status).toBe(200);

    const logs = await auditsFor(user);
    expect(logs.filter((l) => l.action === 'auth.new_device')).toHaveLength(1);
    expect(logs.filter((l) => l.action === 'auth.2fa_passed')).toHaveLength(2);
    expect(await withTenant(company.id, (db) => db.count(Notification, { userId: user.id }))).toBe(1);
  });

  it('a different user agent is a new device', async () => {
    const user = await newUser();
    await verify({ challengeId: await challengeFor(user, {}, FIREFOX_MAC), code: totpCode(user) }, FIREFOX_MAC);
    const [code] = await regenerateBackupCodes(user.id);
    await verify({ challengeId: await challengeFor(user, {}, CHROME_WIN), backupCode: code }, CHROME_WIN);
    expect((await auditsFor(user)).filter((l) => l.action === 'auth.new_device')).toHaveLength(2);
  });
});

describe('validation (400)', () => {
  it.each([
    ['neither code nor backupCode', { challengeId: '00000000-0000-4000-8000-000000000000' }, 'code'],
    ['both code and backupCode', { challengeId: '00000000-0000-4000-8000-000000000000', code: '123456', backupCode: 'aaaaa-bbbbb' }, 'code'],
    ['a code that is not 6 digits', { challengeId: '00000000-0000-4000-8000-000000000000', code: '12ab56' }, 'code'],
    ['a malformed challengeId', { challengeId: 'nope', code: '123456' }, 'challengeId'],
    ['a too-short backup code', { challengeId: '00000000-0000-4000-8000-000000000000', backupCode: 'abc' }, 'backupCode'],
    ['a non-boolean trustDevice', { challengeId: '00000000-0000-4000-8000-000000000000', code: '123456', trustDevice: 'yes' }, 'trustDevice'],
  ])('%s', async (_name, body, field) => {
    const res = await verify(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.fields[field]).toBeDefined();
  });

  it('rejects unknown keys', async () => {
    const res = await verify({ challengeId: '00000000-0000-4000-8000-000000000000', code: '123456', userId: 'x' });
    expect(res.status).toBe(400);
  });
});

describe('a challenge for a disabled account', () => {
  it('is rejected with 410', async () => {
    const user = await newUser();
    const challengeId = await challengeFor(user);
    await User.updateOne({ _id: user.id }, { $set: { isActive: false } });
    expect((await verify({ challengeId, code: totpCode(user) })).status).toBe(410);
  });
});
