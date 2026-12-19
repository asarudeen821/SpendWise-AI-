import { generateSync } from 'otplib';
import request from 'supertest';
import app from '../app';
import { sha256 } from '../lib/auth';
import { openSecret } from '../lib/crypto';
import { withTenant } from '../lib/tenant';
import { AuditLog, BackupCode, Session, User } from '../models';
import { PASSWORD, bearer, cleanup, closeDb, createCompany, createUser, refreshCookie } from './helpers';

let company: Awaited<ReturnType<typeof createCompany>>;
const userIds: string[] = [];

const newUser = async (opts: Parameters<typeof createUser>[0] = {}) => {
  const u = await createUser({ memberships: [{ merchantId: company.id, role: 'ADMIN' }], ...opts });
  userIds.push(u.id);
  return u;
};
const post = (path: string, user: User, body?: object) =>
  request(app).post(`/api/auth/2fa/${path}`).set('Authorization', bearer(user)).send(body);
const codeFor = (secret: string, offsetSeconds = 0) =>
  generateSync({ secret, strategy: 'totp', epoch: Math.floor(Date.now() / 1000) + offsetSeconds });
const audits = (user: User) => withTenant(company.id, (db) => db.find(AuditLog, { actorId: user.id }));

/** setup + enable; returns the secret and backup codes. */
async function enrol(user: User) {
  const { secret } = (await post('setup', user)).body;
  const res = await post('enable', user, { code: codeFor(secret) });
  expect(res.status).toBe(200);
  return { secret: secret as string, backupCodes: res.body.backupCodes as string[] };
}

beforeAll(async () => {
  company = await createCompany('2fa-setup');
});
afterAll(async () => {
  await cleanup([company.id], userIds);
  await closeDb();
});

describe('POST /api/auth/2fa/setup', () => {
  it('returns a secret + otpauth URL; 2FA stays OFF and the secret is sealed at rest', async () => {
    const user = await newUser();
    const res = await post('setup', user);
    expect(res.status).toBe(200);
    expect(res.body.secret).toMatch(/^[A-Z2-7]{16,}$/);
    expect(res.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\/SpendWise:/);
    expect(res.body.otpauthUrl).toContain(`secret=${res.body.secret}`);

    const row = await User.findById(user.id).select('+passwordHash +totpSecret');
    expect(row!.twoFactorOn).toBe(false);
    expect(row!.totpSecret).not.toContain(res.body.secret);
    expect(openSecret(row!.totpSecret!)).toBe(res.body.secret);

    // audited, with no secret anywhere in the row
    const logs = (await audits(user)).filter((l) => l.action === 'auth.2fa_setup_started');
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs[0])).not.toContain(res.body.secret);

    // password sign-in is unchanged until it is enabled
    const login = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });
    expect(login.body.requires2fa).toBeUndefined();
    expect(login.body.accessToken).toEqual(expect.any(String));
  });

  it('calling it again replaces the pending secret', async () => {
    const user = await newUser();
    const a = (await post('setup', user)).body.secret;
    const b = (await post('setup', user)).body.secret;
    expect(b).not.toBe(a);
    expect((await post('enable', user, { code: codeFor(a) })).status).toBe(422); // the old secret no longer works
    expect((await post('enable', user, { code: codeFor(b) })).status).toBe(200);
  });

  it('409 when 2FA is already on; 401 when not signed in', async () => {
    const user = await newUser();
    await enrol(user);
    expect((await post('setup', user)).status).toBe(409);
    expect((await request(app).post('/api/auth/2fa/setup')).status).toBe(401);
  });
});

describe('POST /api/auth/2fa/enable', () => {
  it('a valid code turns 2FA on and returns 10 backup codes once (stored hashed); audited', async () => {
    const user = await newUser();
    const { backupCodes } = await enrol(user);

    expect(backupCodes).toHaveLength(10);
    expect(new Set(backupCodes).size).toBe(10);
    expect(backupCodes[0]).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    const rows = await BackupCode.find({ userId: user.id });
    expect(rows).toHaveLength(10);
    expect(rows.every((r) => /^\$2[aby]\$/.test(r.codeHash))).toBe(true);

    expect((await User.findById(user.id))!.twoFactorOn).toBe(true);
    expect((await audits(user)).map((l) => l.action)).toContain('auth.2fa_enabled');
  });

  it('a wrong code is 422 INVALID_CODE and 2FA stays off', async () => {
    const user = await newUser();
    const { secret } = (await post('setup', user)).body;
    const wrong = codeFor(secret) === '000000' ? '111111' : '000000';
    const res = await post('enable', user, { code: wrong });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_CODE');
    expect((await User.findById(user.id))!.twoFactorOn).toBe(false);
    expect(await BackupCode.countDocuments({ userId: user.id })).toBe(0);
  });

  it('422 when setup was never started; 409 when already on', async () => {
    const fresh = await newUser();
    const res = await post('enable', fresh, { code: '123456' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('SETUP_NOT_STARTED');

    const on = await newUser();
    const { secret } = await enrol(on);
    expect((await post('enable', on, { code: codeFor(secret, 30) })).status).toBe(409);
  });

  it('400 on a bad code / unknown keys; 401 when not signed in', async () => {
    const user = await newUser();
    const bad = await post('enable', user, { code: '12ab' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.code).toBeDefined();
    expect((await post('enable', user, { code: '123456', twoFactorOn: true })).status).toBe(400);
    expect((await request(app).post('/api/auth/2fa/enable').send({ code: '123456' })).status).toBe(401);
  });
});

describe('end to end: enrol, then sign in with the new second step', () => {
  it('after enable, password login is challenged; the app code and a backup code both complete it', async () => {
    const user = await newUser();
    const { secret, backupCodes } = await enrol(user);

    const login = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });
    expect(login.body).toEqual({ requires2fa: true, challengeId: expect.any(String) });

    // the code used at enable is replay-protected, so the app's next code (next step) is used here
    const viaApp = await request(app).post('/api/auth/2fa/verify').send({ challengeId: login.body.challengeId, code: codeFor(secret, 30) });
    expect(viaApp.status).toBe(200);

    const login2 = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });
    const viaBackup = await request(app).post('/api/auth/2fa/verify').send({ challengeId: login2.body.challengeId, backupCode: backupCodes[0] });
    expect(viaBackup.status).toBe(200);
  });
});

describe('POST /api/auth/2fa/backup-codes', () => {
  it('password + code gives 10 new codes and the old ones stop working', async () => {
    const user = await newUser();
    const { secret, backupCodes } = await enrol(user);
    const res = await post('backup-codes', user, { password: PASSWORD, code: codeFor(secret, 30) });
    expect(res.status).toBe(200);
    expect(res.body.backupCodes).toHaveLength(10);
    expect(res.body.backupCodes).not.toContain(backupCodes[0]);
    expect(await BackupCode.countDocuments({ userId: user.id, usedAt: null })).toBe(10);

    const login = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });
    const old = await request(app).post('/api/auth/2fa/verify').send({ challengeId: login.body.challengeId, backupCode: backupCodes[0] });
    expect(old.status).toBe(401);
    expect((await audits(user)).map((l) => l.action)).toContain('auth.backup_codes_regenerated');
  });

  it('can be confirmed with a backup code instead of an app code', async () => {
    const user = await newUser();
    const { backupCodes } = await enrol(user);
    const res = await post('backup-codes', user, { password: PASSWORD, backupCode: backupCodes[0] });
    expect(res.status).toBe(200);
  });

  it('wrong password -> 422 WRONG_PASSWORD; wrong code -> 422 INVALID_CODE; neither changes anything', async () => {
    const user = await newUser();
    const { secret, backupCodes } = await enrol(user);

    const badPw = await post('backup-codes', user, { password: 'nope', code: codeFor(secret, 30) });
    expect(badPw.status).toBe(422);
    expect(badPw.body.error.code).toBe('WRONG_PASSWORD');

    const badCode = await post('backup-codes', user, { password: PASSWORD, code: '000000' === codeFor(secret, 30) ? '111111' : '000000' });
    expect(badCode.status).toBe(422);
    expect(badCode.body.error.code).toBe('INVALID_CODE');

    const rows = await BackupCode.find({ userId: user.id });
    expect(rows).toHaveLength(10);
    expect(rows.every((r) => r.usedAt === null)).toBe(true);
    expect(backupCodes).toHaveLength(10);
  });

  it('422 TWO_FACTOR_OFF when 2FA is not on; 400 on bad input; 401 when not signed in', async () => {
    const user = await newUser();
    const off = await post('backup-codes', user, { password: PASSWORD, code: '123456' });
    expect(off.status).toBe(422);
    expect(off.body.error.code).toBe('TWO_FACTOR_OFF');

    expect((await post('backup-codes', user, { password: PASSWORD })).status).toBe(400); // neither code nor backupCode
    expect((await post('backup-codes', user, { code: '123456' })).status).toBe(400); // no password
    expect((await request(app).post('/api/auth/2fa/backup-codes').send({ password: PASSWORD, code: '123456' })).status).toBe(401);
  });
});

describe('POST /api/auth/2fa/disable', () => {
  it('password + code turns it off: secret, backup codes and trusted devices are wiped; login is plain again', async () => {
    const user = await newUser();
    const { secret } = await enrol(user);

    // a trusted device exists
    const trusted = await Session.create({
      userId: user.id, refreshTokenHash: sha256('trusted-' + user.id), trusted2faUntil: new Date(Date.now() + 86_400_000),
    });

    const res = await post('disable', user, { password: PASSWORD, code: codeFor(secret, 30) });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ twoFactorOn: false });

    const row = await User.findById(user.id).select('+passwordHash +totpSecret');
    expect(row).toMatchObject({ twoFactorOn: false, totpSecret: null, totpLastStep: null });
    expect(await BackupCode.countDocuments({ userId: user.id })).toBe(0);
    expect((await Session.findById(trusted.id))!.trusted2faUntil).toBeNull();
    expect((await audits(user)).map((l) => l.action)).toContain('auth.2fa_disabled');

    const login = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });
    expect(login.body.requires2fa).toBeUndefined();
    expect(refreshCookie(login)).toHaveLength(86);
  });

  it('works with a backup code, which is consumed', async () => {
    const user = await newUser();
    const { backupCodes } = await enrol(user);
    expect((await post('disable', user, { password: PASSWORD, backupCode: backupCodes[3] })).status).toBe(200);
  });

  it('wrong password or wrong code is refused (422) and 2FA stays on', async () => {
    const user = await newUser();
    const { secret } = await enrol(user);
    expect((await post('disable', user, { password: 'nope', code: codeFor(secret, 30) })).body.error.code).toBe('WRONG_PASSWORD');
    expect((await post('disable', user, { password: PASSWORD, code: '000000' === codeFor(secret, 30) ? '111111' : '000000' })).body.error.code).toBe('INVALID_CODE');
    expect((await User.findById(user.id))!.twoFactorOn).toBe(true);
  });

  it('422 TWO_FACTOR_OFF when already off; 400 on bad input; 401 when not signed in', async () => {
    const user = await newUser();
    expect((await post('disable', user, { password: PASSWORD, code: '123456' })).body.error.code).toBe('TWO_FACTOR_OFF');
    expect((await post('disable', user, { password: PASSWORD, code: '12', backupCode: 'abcdefgh' })).status).toBe(400);
    expect((await request(app).post('/api/auth/2fa/disable').send({ password: PASSWORD, code: '123456' })).status).toBe(401);
  });
});
