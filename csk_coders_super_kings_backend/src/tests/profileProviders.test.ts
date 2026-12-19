import crypto from 'crypto';
import request from 'supertest';
import app from '../app';
import { sealSecret } from '../lib/crypto';
import { withTenant } from '../lib/tenant';
import { AuditLog, User, UserIdentity } from '../models';
import { type FakeIdentity, startFakeOidc } from './fakeOidc';
import { bearer, cleanup, closeDb, createCompany, createUser, refreshCookie } from './helpers';

type TUser = Awaited<ReturnType<typeof createUser>>;
const tag = crypto.randomBytes(3).toString('hex');
const WEB = 'http://localhost:3000';
const userIds: string[] = [];
let acme: Awaited<ReturnType<typeof createCompany>>;
let google: Awaited<ReturnType<typeof startFakeOidc>>;
let microsoft: Awaited<ReturnType<typeof startFakeOidc>>;

const mk = async (opts: { password?: boolean } = {}) => {
  const u = await createUser({ memberships: [{ merchantId: acme.id, role: 'VIEWER' }] });
  if (opts.password === false) await User.updateOne({ _id: u.id }, { $set: { passwordHash: null } });
  userIds.push(u.id);
  return u;
};
const sub = (s: string) => `${s}-${tag}`;
const oauthCookie = (res: request.Response) =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('sw_oauth='))!.split(';')[0];
const errorOf = (res: request.Response) => new URL(res.headers.location).searchParams.get('error');
const local = (url: string) => { const u = new URL(url); return u.pathname + u.search; };

/** Plays the browser from a /link or /signin start URL to the callback's redirect. */
async function browse(startPath: string, fake: typeof google, identity: FakeIdentity) {
  fake.setIdentity(identity);
  const start = await request(app).get(startPath);
  expect(start.status).toBe(302);
  if (!start.headers.location.startsWith(fake.base)) return start; // refused before reaching the provider
  const authorize = await fetch(start.headers.location, { redirect: 'manual' });
  const back = new URL(authorize.headers.get('location')!);
  return request(app).get(`${back.pathname}${back.search}`).set('Cookie', oauthCookie(start));
}

async function link(user: TUser, provider: 'google' | 'microsoft', identity: FakeIdentity) {
  const res = await request(app).post(`/api/profile/providers/${provider}/connect`).set('Authorization', bearer(user));
  expect(res.status).toBe(200);
  return browse(local(res.body.url), provider === 'google' ? google : microsoft, identity);
}

beforeAll(async () => {
  acme = await createCompany('prov');
  google = await startFakeOidc();
  microsoft = await startFakeOidc();
  Object.assign(process.env, {
    API_BASE_URL: 'http://localhost:4000',
    GOOGLE_CLIENT_ID: 'google-client', GOOGLE_CLIENT_SECRET: 'google-secret', GOOGLE_ISSUER: google.base,
    MICROSOFT_CLIENT_ID: 'ms-client', MICROSOFT_CLIENT_SECRET: 'ms-secret', MICROSOFT_ISSUER: microsoft.base,
  });
});
afterAll(async () => {
  await cleanup([acme.id], userIds);
  await google.close();
  await microsoft.close();
  for (const k of ['API_BASE_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_ISSUER', 'MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'MICROSOFT_ISSUER']) delete process.env[k];
  await closeDb();
});

describe('POST /api/profile/providers/:provider/connect (linking)', () => {
  it('links the provider account to the signed-in user, audited; shows in GET /api/profile', async () => {
    const user = await mk();
    const done = await link(user, 'google', { sub: sub('link-1'), email: 'kavya.personal@gmail.example', email_verified: true });
    expect(done.headers.location).toBe(`${WEB}/settings/profile?linked=google`);

    const profile = await request(app).get('/api/profile').set('Authorization', bearer(user));
    expect(profile.body.providers).toEqual([{ provider: 'google', email: 'kavya.personal@gmail.example', linkedAt: expect.any(String) }]);
    const logs = await withTenant(acme.id, (db) => db.find(AuditLog, { actorId: user.id, action: 'auth.provider_linked' }));
    expect(logs).toHaveLength(1);

    const again = await request(app).post('/api/profile/providers/google/connect').set('Authorization', bearer(user));
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_LINKED');
  });

  it("a provider account that belongs to someone else can't be linked (identity_in_use)", async () => {
    const owner = await mk();
    const other = await mk();
    await link(owner, 'google', { sub: sub('taken'), email_verified: true });
    const res = await link(other, 'google', { sub: sub('taken'), email_verified: true });
    expect(res.headers.location).toBe(`${WEB}/settings/profile?error=identity_in_use`);
    expect(await UserIdentity.countDocuments({ userId: other.id })).toBe(0);
  });

  it('a forged or expired ticket never reaches the provider (invalid_state); a signed-out ticket fails (session_ended)', async () => {
    const user = await mk();
    const forged = await request(app).get('/api/auth/oauth/google/link?ticket=junk');
    expect(forged.headers.location).toBe(`${WEB}/settings/profile?error=invalid_state`);

    const expired = sealSecret(JSON.stringify({ p: 'google', u: user.id, s: crypto.randomUUID(), exp: Date.now() - 1 }));
    expect(errorOf(await request(app).get(`/api/auth/oauth/google/link?ticket=${encodeURIComponent(expired)}`))).toBe('invalid_state');

    const wrongProvider = (await request(app).post('/api/profile/providers/google/connect').set('Authorization', bearer(user))).body.url;
    expect(errorOf(await request(app).get(local(wrongProvider).replace('/google/', '/microsoft/')))).toBe('invalid_state');

    const deadSession = sealSecret(JSON.stringify({ p: 'google', u: user.id, s: crypto.randomUUID(), exp: Date.now() + 60_000 }));
    expect(errorOf(await request(app).get(`/api/auth/oauth/google/link?ticket=${encodeURIComponent(deadSession)}`))).toBe('session_ended');
  });

  it('404 for a provider that is not configured; 400 for an unknown provider; 401 signed out', async () => {
    const user = await mk();
    const saved = process.env.MICROSOFT_CLIENT_ID;
    delete process.env.MICROSOFT_CLIENT_ID;
    const res = await request(app).post('/api/profile/providers/microsoft/connect').set('Authorization', bearer(user));
    process.env.MICROSOFT_CLIENT_ID = saved;
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PROVIDER_NOT_CONFIGURED');
    expect((await request(app).post('/api/profile/providers/facebook/connect').set('Authorization', bearer(user))).status).toBe(400);
    expect((await request(app).post('/api/profile/providers/google/connect')).status).toBe(401);
  });
});

describe('signing in with a linked account', () => {
  it('signs in the linked user (refresh cookie set), or asks for the 2FA code when it is on', async () => {
    const user = await mk();
    await link(user, 'microsoft', { sub: sub('signin-1'), email_verified: true });

    const res = await browse('/api/auth/oauth/microsoft/signin', microsoft, { sub: sub('signin-1') });
    expect(res.headers.location).toBe(`${WEB}/`);
    const refreshed = await request(app).post('/api/auth/refresh').set('Cookie', `sw_refresh=${refreshCookie(res)}`);
    expect(refreshed.body.user.id).toBe(user.id);

    await User.updateOne({ _id: user.id }, { $set: { twoFactorOn: true } });
    const twoStep = await browse('/api/auth/oauth/microsoft/signin', microsoft, { sub: sub('signin-1') });
    const to = new URL(twoStep.headers.location);
    expect(to.pathname).toBe('/login/2fa');
    expect(to.searchParams.get('challenge')).toMatch(/^[0-9a-f-]{36}$/);
    expect(refreshCookie(twoStep)).toBe('');
  });

  it('an unknown provider account on /signin: no_account (nothing is created)', async () => {
    const res = await browse('/api/auth/oauth/google/signin', google, { sub: sub('nobody'), email: `nobody-${tag}@x.example`, email_verified: true });
    expect(res.headers.location).toBe(`${WEB}/login?error=no_account`);
    expect(await User.countDocuments({ email: `nobody-${tag}@x.example` })).toBe(0);
  });
});

describe('DELETE /api/profile/providers/:provider (last sign-in method protection)', () => {
  it('refuses to remove the only way to sign in (no password, one linked account): 422 LAST_SIGN_IN_METHOD', async () => {
    const user = await mk({ password: false });
    await UserIdentity.create({ userId: user.id, provider: 'google', subject: sub('only') });
    const res = await request(app).delete('/api/profile/providers/google').set('Authorization', bearer(user));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('LAST_SIGN_IN_METHOD');
    expect(await UserIdentity.countDocuments({ userId: user.id })).toBe(1);

    // with a second linked account it may go
    await UserIdentity.create({ userId: user.id, provider: 'microsoft', subject: sub('second') });
    expect((await request(app).delete('/api/profile/providers/google').set('Authorization', bearer(user))).status).toBe(204);
    // ...but now Microsoft is the last one
    expect((await request(app).delete('/api/profile/providers/microsoft').set('Authorization', bearer(user))).status).toBe(422);

    // setting a password unlocks it
    expect((await request(app).post('/api/profile/password').set('Authorization', bearer(user)).send({ new: 'Own-pass-123' })).status).toBe(200);
    expect((await request(app).delete('/api/profile/providers/microsoft').set('Authorization', bearer(user))).status).toBe(204);
    expect(await UserIdentity.countDocuments({ userId: user.id })).toBe(0);
  });

  it('a user with a password may remove their only linked account; audited', async () => {
    const user = await mk();
    await UserIdentity.create({ userId: user.id, provider: 'google', subject: sub('pw-user') });
    expect((await request(app).delete('/api/profile/providers/google').set('Authorization', bearer(user))).status).toBe(204);
    const logs = await withTenant(acme.id, (db) => db.find(AuditLog, { actorId: user.id, action: 'auth.provider_unlinked' }));
    expect(logs[0].meta).toEqual({ provider: 'google' });
  });

  it("404 when not linked (another user's link doesn't count); 400 unknown provider; 401 signed out", async () => {
    const user = await mk();
    const other = await mk();
    await UserIdentity.create({ userId: other.id, provider: 'google', subject: sub('others') });
    expect((await request(app).delete('/api/profile/providers/google').set('Authorization', bearer(user))).status).toBe(404);
    expect(await UserIdentity.countDocuments({ userId: other.id })).toBe(1);
    expect((await request(app).delete('/api/profile/providers/github').set('Authorization', bearer(user))).status).toBe(400);
    expect((await request(app).delete('/api/profile/providers/google')).status).toBe(401);
  });
});
