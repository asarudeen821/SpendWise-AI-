import crypto from 'crypto';
import request from 'supertest';
import app from '../app';
import { sealSecret } from '../lib/crypto';
import { withTenant } from '../lib/tenant';
import { AuditLog, Membership, Merchant, User } from '../models';
import { cleanupAccounts, closeDb, rawSetCookie, refreshCookie } from './helpers';
import { type FakeIdentity, startFakeOidc } from './fakeOidc';

const tag = crypto.randomBytes(3).toString('hex');
const emails: string[] = [];
let n = 0;
const newEmail = () => {
  const e = `oauth${tag}${n++}@oauth-test.example`;
  emails.push(e);
  return e;
};
const WEB = 'http://localhost:3000'; // WEB_ORIGIN default
const CONSUMER_TID = '9188040d-6c67-4c5b-b112-36a304b66dad';

let google: Awaited<ReturnType<typeof startFakeOidc>>;
let microsoft: Awaited<ReturnType<typeof startFakeOidc>>;

beforeAll(async () => {
  google = await startFakeOidc();
  microsoft = await startFakeOidc({ templatedIssuer: true });
  Object.assign(process.env, {
    API_BASE_URL: 'http://localhost:4000',
    GOOGLE_CLIENT_ID: 'google-client', GOOGLE_CLIENT_SECRET: 'google-secret', GOOGLE_ISSUER: google.base,
    MICROSOFT_CLIENT_ID: 'ms-client', MICROSOFT_CLIENT_SECRET: 'ms-secret', MICROSOFT_ISSUER: `${microsoft.base}/common/v2.0`,
  });
});
afterAll(async () => {
  await cleanupAccounts(emails);
  await google.close();
  await microsoft.close();
  for (const k of ['API_BASE_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_ISSUER', 'MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'MICROSOFT_ISSUER']) delete process.env[k];
  await closeDb();
});

const company = (name = `OAuth Co ${tag}`) => ({ companyName: name, companySize: '201-500', country: 'IN' });
const startUrl = (provider: string, q: Record<string, string> = company()) =>
  `/api/auth/oauth/${provider}/start?${new URLSearchParams(q)}`;
const oauthCookie = (res: request.Response) =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('sw_oauth='))!;

/** Plays the browser: /start -> provider authorize -> /callback. Returns every step. */
async function runFlow(
  provider: 'google' | 'microsoft',
  fake: typeof google,
  identity: FakeIdentity,
  q: Record<string, string> = company(),
) {
  // Provider accounts (sub) are now remembered as sign-in methods: keep them unique per run, so a
  // leftover from an earlier run signs nobody in.
  fake.setIdentity({ ...identity, sub: `${identity.sub}-${tag}` });
  const start = await request(app).get(startUrl(provider, q));
  expect(start.status).toBe(302);
  const authorize = await fetch(start.headers.location, { redirect: 'manual' }); // the user signs in at the provider
  const back = new URL(authorize.headers.get('location')!);
  const cookie = oauthCookie(start).split(';')[0];
  const callback = await request(app)
    .get(`/api/auth/oauth/${provider}/callback${back.search}`)
    .set('Cookie', cookie);
  return { start, back, cookie, callback };
}
const errorOf = (res: request.Response) => new URL(res.headers.location).searchParams.get('error');

describe('GET /api/auth/oauth/:provider/start', () => {
  it('302 to the provider with PKCE (S256), state, nonce and the right client + redirect URI; sets a sealed cookie', async () => {
    const res = await request(app).get(startUrl('google'));
    expect(res.status).toBe(302);
    const url = new URL(res.headers.location);
    expect(url.origin + url.pathname).toBe(`${google.base}/authorize`);
    expect(url.searchParams.get('client_id')).toBe('google-client');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('openid email profile');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toHaveLength(43);
    expect(url.searchParams.get('state')!.length).toBeGreaterThan(10);
    expect(url.searchParams.get('nonce')!.length).toBeGreaterThan(10);
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:4000/api/auth/oauth/google/callback');

    const cookie = oauthCookie(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\/api\/auth\/oauth/);
    expect(decodeURIComponent(cookie)).not.toContain(url.searchParams.get('state')!); // sealed, not readable
  });

  it('works for Microsoft too', async () => {
    const res = await request(app).get(startUrl('microsoft'));
    expect(res.status).toBe(302);
    expect(new URL(res.headers.location).searchParams.get('client_id')).toBe('ms-client');
  });

  it('404 for an unknown provider and for one that is not configured', async () => {
    expect((await request(app).get(startUrl('facebook'))).status).toBe(404);
    const saved = process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_ID;
    const res = await request(app).get(startUrl('google'));
    process.env.GOOGLE_CLIENT_ID = saved;
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PROVIDER_NOT_CONFIGURED');
  });

  it('400 when the company details are missing or invalid', async () => {
    expect((await request(app).get('/api/auth/oauth/google/start')).status).toBe(400);
    const bad = await request(app).get(startUrl('google', { companyName: 'X', companySize: 'huge', country: 'India' }));
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fields)).toEqual(expect.arrayContaining(['companyName', 'companySize', 'country']));
  });
});

describe('Google sign-up (same creation path, e-mail verified by the provider)', () => {
  it('creates the user (no password), the company, an OWNER membership, signs in and redirects to onboarding', async () => {
    const email = newEmail();
    const name = `Goog ${tag}`;
    const { callback } = await runFlow('google', google,
      { sub: 'g-1', email, email_verified: true, name: 'Gita Menon', picture: 'https://img.example/g.png' }, company(name));

    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(`${WEB}/onboarding`);
    expect(rawSetCookie(callback)).toMatch(/HttpOnly/i);
    expect(rawSetCookie(callback)).toMatch(/SameSite=Strict/i);
    expect(oauthCookie(callback)).toMatch(/sw_oauth=;/); // the flow cookie is cleared

    const user = (await User.findOne({ email }).select('+passwordHash +totpSecret'))!;
    expect(user).toMatchObject({ name: 'Gita Menon', passwordHash: null, avatarUrl: 'https://img.example/g.png', twoFactorOn: false });

    const m = (await Merchant.findOne({ name }))!;
    expect(m).toMatchObject({ slug: `goog-${tag}`, currency: 'INR', paused: false, onboardingStep: 1, companySize: '201-500', country: 'IN' });
    const memberships = await Membership.find({ userId: user.id });
    expect(memberships.map((x) => [x.merchantId, x.role])).toEqual([[m.id, 'OWNER']]);
    expect(user.lastMerchantId).toBe(m.id);

    const logs = await withTenant(m.id, (db) => db.find(AuditLog, {}));
    const created = logs.find((l) => l.action === 'company.created')!;
    expect(created.meta).toMatchObject({ via: 'google', slug: m.slug });
    expect(logs.find((l) => l.action === 'auth.sign_in')!.summary).toContain('google');

    // the web app now calls /refresh with the cookie to get its access token
    const refreshed = await request(app).post('/api/auth/refresh').set('Cookie', `sw_refresh=${refreshCookie(callback)}`);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.accessToken).toEqual(expect.any(String));
    expect(refreshed.body.memberships).toEqual([expect.objectContaining({ merchantId: m.id, role: 'OWNER', status: 'ACTIVE' })]);

    // a Google-only account has no password to log in with
    expect((await request(app).post('/api/auth/login').send({ email, password: 'anything1' })).status).toBe(401);
  });

  it('company slugs stay unique across e-mail and Google sign-ups', async () => {
    const name = `Shared ${tag}`;
    const a = await runFlow('google', google, { sub: 'g-2', email: newEmail(), email_verified: true, name: 'A' }, company(name));
    const b = await runFlow('google', google, { sub: 'g-3', email: newEmail(), email_verified: true, name: 'B' }, company(name));
    expect(a.callback.status).toBe(302);
    expect(b.callback.status).toBe(302);
    expect((await Merchant.find({ name }).sort({ slug: 1 })).map((m) => m.slug)).toEqual([`shared-${tag}`, `shared-${tag}-2`]);
  });

  it('falls back to the e-mail name when the provider sends no name', async () => {
    const email = newEmail();
    await runFlow('google', google, { sub: 'g-4', email, email_verified: true }, company(`NoName ${tag}`));
    expect((await User.findOne({ email }))!.name).toBe(email.split('@')[0]);
  });

  it('an unverified e-mail is refused and nothing is created', async () => {
    const email = newEmail();
    const { callback } = await runFlow('google', google, { sub: 'g-5', email, email_verified: false, name: 'X' }, company(`Unver ${tag}`));
    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(`${WEB}/signup?error=email_not_verified`);
    expect(await User.countDocuments({ email })).toBe(0);
    expect(await Merchant.countDocuments({ name: `Unver ${tag}` })).toBe(0);
    expect(rawSetCookie(callback)).toBe('');
  });

  it('an existing account is refused (account_exists) and no second company is created', async () => {
    const email = newEmail();
    await User.create({ email, name: 'Already here', passwordHash: null });
    const { callback } = await runFlow('google', google, { sub: 'g-6', email, email_verified: true, name: 'X' }, company(`Dup ${tag}`));
    expect(callback.headers.location).toBe(`${WEB}/signup?error=account_exists`);
    expect(await Merchant.countDocuments({ name: `Dup ${tag}` })).toBe(0);
  });

  it('e-mail comparison is case-insensitive', async () => {
    const email = newEmail();
    await User.create({ email, name: 'Already here', passwordHash: null });
    const { callback } = await runFlow('google', google, { sub: 'g-7', email: email.toUpperCase(), email_verified: true }, company(`Case ${tag}`));
    expect(errorOf(callback)).toBe('account_exists');
  });
});

describe('Microsoft sign-up (multi-tenant "common" issuer)', () => {
  it('personal Microsoft account: its e-mail is trusted', async () => {
    const email = newEmail();
    const { callback } = await runFlow('microsoft', microsoft,
      { sub: 'm-1', email, name: 'Mira Das', tid: CONSUMER_TID }, company(`MSA ${tag}`));
    expect(callback.headers.location).toBe(`${WEB}/onboarding`);
    const user = (await User.findOne({ email }))!;
    expect(await Membership.countDocuments({ userId: user.id, role: 'OWNER' })).toBe(1);
    const m = (await Merchant.findOne({ name: `MSA ${tag}` }))!;
    const logs = await withTenant(m.id, (db) => db.find(AuditLog, { action: 'company.created' }));
    expect(logs[0].meta).toMatchObject({ via: 'microsoft' });
  });

  it('work account with xms_edov (domain ownership verified): accepted, validated against its own tenant issuer', async () => {
    const email = newEmail();
    const { callback } = await runFlow('microsoft', microsoft,
      { sub: 'm-2', email, name: 'Work User', tid: crypto.randomUUID(), xms_edov: true }, company(`MSW ${tag}`));
    expect(callback.headers.location).toBe(`${WEB}/onboarding`);
  });

  it('work account WITHOUT proof the address is verified: refused (the e-mail claim alone is admin-editable)', async () => {
    const email = newEmail();
    const { callback } = await runFlow('microsoft', microsoft,
      { sub: 'm-3', email, name: 'Unverified', tid: crypto.randomUUID() }, company(`MSX ${tag}`));
    expect(errorOf(callback)).toBe('email_not_verified');
    expect(await User.countDocuments({ email })).toBe(0);
  });

  it('no e-mail claim at all: refused', async () => {
    const { callback } = await runFlow('microsoft', microsoft, { sub: 'm-4', name: 'No Mail', tid: CONSUMER_TID }, company(`MSN ${tag}`));
    expect(errorOf(callback)).toBe('email_not_verified');
  });
});

describe('ID token validation', () => {
  it.each([
    ['signed with a key that is not the provider\'s', 'signature'],
    ['carrying a different nonce (replayed / injected)', 'nonce'],
    ['issued for another client (audience)', 'audience'],
  ] as const)('an ID token %s is refused; nothing is created', async (_n, how) => {
    const email = newEmail();
    google.misbehave(how);
    try {
      const { callback } = await runFlow('google', google, { sub: 'bad-' + how, email, email_verified: true, name: 'Evil' }, company(`Forged ${how} ${tag}`));
      expect(callback.headers.location).toBe(`${WEB}/signup?error=oauth_failed`);
    } finally {
      google.misbehave(null);
    }
    expect(await User.countDocuments({ email })).toBe(0);
    expect(await Merchant.countDocuments({ name: `Forged ${how} ${tag}` })).toBe(0);
  });

  it.each(['signature', 'nonce', 'audience'] as const)('same checks on the Microsoft multi-tenant path: %s', async (how) => {
    const email = newEmail();
    microsoft.misbehave(how);
    try {
      const { callback } = await runFlow('microsoft', microsoft, { sub: 'ms-bad-' + how, email, name: 'Evil', tid: CONSUMER_TID }, company(`MSForged ${how} ${tag}`));
      expect(errorOf(callback)).toBe('oauth_failed');
    } finally {
      microsoft.misbehave(null);
    }
    expect(await User.countDocuments({ email })).toBe(0);
  });
});

describe('callback safety', () => {
  it('no cookie, a tampered cookie, or a cookie for another provider: invalid_state, nothing created', async () => {
    const email = newEmail();
    google.setIdentity({ sub: 's-1', email, email_verified: true });
    const start = await request(app).get(startUrl('google'));
    const auth = await fetch(start.headers.location, { redirect: 'manual' });
    const search = new URL(auth.headers.get('location')!).search;
    const cookie = oauthCookie(start).split(';')[0];

    const none = await request(app).get(`/api/auth/oauth/google/callback${search}`);
    expect(errorOf(none)).toBe('invalid_state');

    const tampered = await request(app).get(`/api/auth/oauth/google/callback${search}`).set('Cookie', cookie.slice(0, -4) + 'AAAA');
    expect(errorOf(tampered)).toBe('invalid_state');

    const wrongProvider = await request(app).get(`/api/auth/oauth/microsoft/callback${search}`).set('Cookie', cookie);
    expect(errorOf(wrongProvider)).toBe('invalid_state');

    expect(await User.countDocuments({ email })).toBe(0);
  });

  it('a state that does not match the cookie (CSRF / login-injection) is refused before any token request', async () => {
    const before = google.tokenRequests;
    const start = await request(app).get(startUrl('google'));
    const cookie = oauthCookie(start).split(';')[0];
    const res = await request(app).get('/api/auth/oauth/google/callback?code=abc&state=forged').set('Cookie', cookie);
    expect(errorOf(res)).toBe('invalid_state');
    expect(google.tokenRequests).toBe(before);
  });

  it('an expired flow (older than 10 min) is refused', async () => {
    const stale = sealSecret(JSON.stringify({
      provider: 'google', state: 's', nonce: 'n', verifier: 'v'.repeat(43), signup: company(), exp: Date.now() - 1000,
    }));
    const res = await request(app).get('/api/auth/oauth/google/callback?code=abc&state=s').set('Cookie', `sw_oauth=${encodeURIComponent(stale)}`);
    expect(errorOf(res)).toBe('invalid_state');
  });

  it('the user denying consent at the provider: oauth_denied', async () => {
    const start = await request(app).get(startUrl('google'));
    const cookie = oauthCookie(start).split(';')[0];
    const res = await request(app).get('/api/auth/oauth/google/callback?error=access_denied').set('Cookie', cookie);
    expect(res.headers.location).toBe(`${WEB}/signup?error=oauth_denied`);
  });

  it('replaying a callback (the provider code is single use) fails and creates nothing more', async () => {
    const email = newEmail();
    const first = await runFlow('google', google, { sub: 'r-1', email, email_verified: true, name: 'R' }, company(`Replay ${tag}`));
    expect(first.callback.headers.location).toBe(`${WEB}/onboarding`);
    const replay = await request(app).get(`/api/auth/oauth/google/callback${first.back.search}`).set('Cookie', first.cookie);
    expect(replay.headers.location).toMatch(/^http:\/\/localhost:3000\/signup\?error=(oauth_failed|account_exists)$/);
    expect(await Merchant.countDocuments({ name: `Replay ${tag}` })).toBe(1);
  });

  it('an unconfigured provider on the callback: provider_not_configured', async () => {
    const saved = process.env.MICROSOFT_CLIENT_ID;
    delete process.env.MICROSOFT_CLIENT_ID;
    const res = await request(app).get('/api/auth/oauth/microsoft/callback?code=a&state=b');
    process.env.MICROSOFT_CLIENT_ID = saved;
    expect(errorOf(res)).toBe('provider_not_configured');
  });
});
