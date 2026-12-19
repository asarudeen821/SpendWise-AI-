import crypto from 'crypto';
import express from 'express';
import request from 'supertest';

// In-memory stand-in for the database layer, so the middleware runs end to end without Postgres.
const sessions = new Map<string, { id: string; userId: string | null; merchantId: string | null; keyId: string; clientPublicKey: string; expiresAt: Date; status: string }>();
const seen = new Set<string>();
jest.mock('../lib/encryptionSessions', () => ({
  findLiveSessionById: async (id: string) => {
    const s = sessions.get(id);
    return s && s.status === 'ACTIVE' && s.expiresAt > new Date() ? s : null;
  },
  claimRequestId: async (sid: string, rid: string) => (seen.has(`${sid}:${rid}`) ? false : (seen.add(`${sid}:${rid}`), true)),
}));

import { env } from '../config/env';
import { signAccessToken } from '../lib/auth';
import { AppError } from '../lib/errors';
import { requestDecryption } from '../middleware/requestDecryption';
import { responseEncryption } from '../middleware/responseEncryption';
import { buildAad, decryptData, encryptData } from '../security/encryption.service';
import { activeKeyId, deriveSessionKeys, publicKeys } from '../security/key-management.service';

const USER = '22222222-2222-4222-8222-222222222222';
const token = `Bearer ${signAccessToken(USER, '33333333-3333-4333-8333-333333333333')}`;

const app = express();
app.use(express.json());
app.use('/api', requestDecryption, responseEncryption);
app.post('/api/echo', (req, res) => res.json({ got: req.body, q: req.query }));
app.get('/api/echo', (req, res) => res.json({ q: req.query }));
app.get('/api/boom', () => { throw new AppError(403, 'FORBIDDEN', 'no'); });
app.get('/api/file', (_req, res) => res.type('text/csv').send('a,b\n1,2'));
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use((err: AppError, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(err.status ?? 500).json({ error: { code: err.code, message: err.message, fields: err.fields } });
});

type S = ReturnType<typeof newSession>;
function newSession(userId: string | null = USER) {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const id = crypto.randomUUID();
  const keyId = activeKeyId();
  sessions.set(id, { id, userId, merchantId: null, keyId, clientPublicKey: ecdh.getPublicKey().toString('base64'), expiresAt: new Date(Date.now() + 60_000), status: 'ACTIVE' });
  return { id, keyId, keys: deriveSessionKeys(keyId, ecdh.getPublicKey(), id) };
}

/** What the browser does: encrypt { rid, ts, body, query } into ONE base64 string. */
function seal(s: S, method: string, path: string, plain: { body?: unknown; query?: string }, o: { rid?: string; ts?: number } = {}): string {
  return encryptData(
    { rid: o.rid ?? crypto.randomUUID(), ts: o.ts ?? Date.now(), ...plain },
    s.keys.request,
    buildAad({ version: 1, keyId: s.keyId, sessionId: s.id, direction: 'req', method, path, requestId: '', merchantId: '' }),
  );
}
const open = (s: S, res: request.Response, method: string, rid: string, path: string) =>
  decryptData(res.body.res, s.keys.response, buildAad({ version: 1, keyId: s.keyId, sessionId: s.id, direction: 'res', method, path, requestId: rid, merchantId: '' }));

/** POST: the body is exactly { req }. */
const post = (s: S, blob: unknown, auth: string | null = token) =>
  request(app).post('/api/echo').set({ 'X-Enc-Session': s.id, ...(auth ? { Authorization: auth } : {}) }).send({ req: blob });
/** GET: the same string in the X-Enc-Req header. */
const get = (s: S, path: string, blob: string, auth: string | null = token) =>
  request(app).get(path).set({ 'X-Enc-Session': s.id, 'X-Enc-Req': blob, ...(auth ? { Authorization: auth } : {}) });

const sealWithRid = (s: S, method: string, path: string, plain: { body?: unknown; query?: string }) => {
  const rid = crypto.randomUUID();
  return { rid, blob: seal(s, method, path, plain, { rid }) };
};

beforeEach(() => { env.ENC_POLICY = 'OPTIONAL'; env.ENC_REQUIRED_PREFIXES = undefined; sessions.clear(); seen.clear(); });
afterAll(() => { env.ENC_POLICY = 'DISABLED'; });

it('has a server key to test with', () => expect(publicKeys().length).toBeGreaterThan(0));

it('DISABLED: nothing changes for plain requests, and marked ones are refused', async () => {
  env.ENC_POLICY = 'DISABLED';
  expect((await request(app).post('/api/echo').send({ a: 1 })).body).toEqual({ got: { a: 1 }, q: {} });
  const s = newSession();
  expect((await post(s, seal(s, 'POST', '/api/echo', {}))).status).toBe(400);
});

it('the request is exactly { req } and the answer exactly { res }; the body is decrypted for the controller', async () => {
  const s = newSession();
  const { rid, blob } = sealWithRid(s, 'POST', '/api/echo', { body: { name: 'Zoom' } });
  const wire = { req: blob };
  expect(Object.keys(wire)).toEqual(['req']);
  const res = await post(s, blob);
  expect(res.status).toBe(200);
  expect(Object.keys(res.body)).toEqual(['res']); // nothing else is visible
  expect(typeof res.body.res).toBe('string');
  expect(res.headers['x-enc']).toBe('1');
  expect(res.headers['cache-control']).toBe('no-store');
  expect(JSON.stringify(res.body)).not.toContain('Zoom');
  expect(open(s, res, 'POST', rid, '/api/echo')).toEqual({ got: { name: 'Zoom' }, q: {} });
});

it('rejects a body with anything besides req', async () => {
  const s = newSession();
  const res = await request(app).post('/api/echo').set({ 'X-Enc-Session': s.id, Authorization: token }).send({ req: seal(s, 'POST', '/api/echo', {}), version: 1 });
  expect(res.body.error.code).toBe('ENCRYPTION_FAILED');
  expect((await request(app).post('/api/echo').set({ 'X-Enc-Session': s.id, Authorization: token }).send({})).body.error.code).toBe('ENCRYPTION_FAILED');
});

it('carries the query string inside the encrypted data for GET (string in the X-Enc-Req header)', async () => {
  const s = newSession();
  const { rid, blob } = sealWithRid(s, 'GET', '/api/echo', { query: 'status=open&limit=5' });
  const res = await get(s, '/api/echo', blob);
  expect(open(s, res, 'GET', rid, '/api/echo')).toEqual({ q: { status: 'open', limit: '5' } });
});

it('encrypts error answers from the app and keeps their status', async () => {
  const s = newSession();
  const { rid, blob } = sealWithRid(s, 'GET', '/api/boom', {});
  const res = await get(s, '/api/boom', blob);
  expect(res.status).toBe(403);
  expect(Object.keys(res.body)).toEqual(['res']);
  expect((open(s, res, 'GET', rid, '/api/boom') as { error: { code: string } }).error.code).toBe('FORBIDDEN');
});

it('does not touch files or other non-JSON answers', async () => {
  const s = newSession();
  const res = await get(s, '/api/file', seal(s, 'GET', '/api/file', {}));
  expect(res.text).toBe('a,b\n1,2');
  expect(res.headers['x-enc']).toBeUndefined();
});

it('replay: same request id twice is refused, and the refusal is encrypted', async () => {
  const s = newSession();
  const { rid, blob } = sealWithRid(s, 'POST', '/api/echo', { body: {} });
  expect((await post(s, blob)).status).toBe(200);
  const again = await post(s, blob);
  expect(again.status).toBe(409);
  expect((open(s, again, 'POST', rid, '/api/echo') as { error: { code: string } }).error.code).toBe('REPLAYED_REQUEST');
});

it('tampering: changed IV, tag, data, wrong key, wrong route, other company, not base64 are all refused', async () => {
  const s = newSession();
  const flip = (blob: string, at: number) => { const b = Buffer.from(blob, 'base64'); b[at] ^= 1; return b.toString('base64'); };
  const blob = seal(s, 'POST', '/api/echo', { body: {} });
  for (const at of [0, 12, 28]) expect((await post(s, flip(blob, at))).body.error.code).toBe('ENCRYPTION_FAILED');
  const wrongKey = encryptData({ rid: crypto.randomUUID(), ts: Date.now() }, crypto.randomBytes(32), buildAad({ version: 1, keyId: s.keyId, sessionId: s.id, direction: 'req', method: 'POST', path: '/api/echo', requestId: '', merchantId: '' }));
  expect((await post(s, wrongKey)).body.error.code).toBe('ENCRYPTION_FAILED');
  expect((await post(s, seal(s, 'POST', '/api/other', {}))).body.error.code).toBe('ENCRYPTION_FAILED'); // made for another route
  const res = await request(app).post('/api/echo').set({ 'X-Enc-Session': s.id, Authorization: token, 'X-Merchant-Id': 'other-company' }).send({ req: seal(s, 'POST', '/api/echo', {}) });
  expect(res.body.error.code).toBe('ENCRYPTION_FAILED'); // company header changed after encrypting
  expect((await post(s, 'not base64!')).body.error.code).toBe('ENCRYPTION_FAILED');
});

it('rejects valid ciphertext whose content is not a proper request (no id / bad JSON shape)', async () => {
  const s = newSession();
  const aad = buildAad({ version: 1, keyId: s.keyId, sessionId: s.id, direction: 'req', method: 'POST', path: '/api/echo', requestId: '', merchantId: '' });
  for (const plain of [{ body: {} }, { rid: 'x', ts: Date.now() }, { rid: crypto.randomUUID(), ts: 'now' }, 'text', null]) {
    expect((await post(s, encryptData(plain, s.keys.request, aad))).body.error.code).toBe('ENCRYPTION_FAILED');
  }
});

it('time window: a stale timestamp is refused (encrypted), with the server time for the client clock', async () => {
  const s = newSession();
  const rid = crypto.randomUUID();
  const res = await post(s, seal(s, 'POST', '/api/echo', { body: {} }, { rid, ts: Date.now() - 3_600_000 }));
  expect(res.status).toBe(400);
  const err = open(s, res, 'POST', rid, '/api/echo') as { error: { code: string; fields: { serverTime: string } } };
  expect(err.error.code).toBe('ENC_CLOCK_SKEW');
  expect(Number(err.error.fields.serverTime)).toBeGreaterThan(0);
});

it('sessions: unknown, revoked, expired, wrong user, no token, bad token', async () => {
  const s = newSession();
  const blob = () => seal(s, 'POST', '/api/echo', { body: {} });
  const code = async (r: request.Response) => r.body.error.code;

  expect(await code(await request(app).post('/api/echo').set({ 'X-Enc-Session': crypto.randomUUID(), Authorization: token }).send({ req: blob() }))).toBe('ENC_SESSION_EXPIRED');
  expect(await code(await request(app).post('/api/echo').set({ 'X-Enc-Session': 'nope', Authorization: token }).send({ req: blob() }))).toBe('ENCRYPTION_FAILED');
  expect(await code(await post(s, blob(), null))).toBe('ENC_SESSION_EXPIRED'); // a user's session needs its token
  expect((await post(s, blob(), 'Bearer junk')).status).toBe(401); // bad token: the client refreshes
  const other = `Bearer ${signAccessToken('44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555')}`;
  expect(await code(await post(s, blob(), other))).toBe('ENC_SESSION_EXPIRED'); // someone else's token

  sessions.get(s.id)!.expiresAt = new Date(Date.now() - 1000);
  expect(await code(await post(s, blob()))).toBe('ENC_SESSION_EXPIRED');
  sessions.get(s.id)!.expiresAt = new Date(Date.now() + 60_000);
  sessions.get(s.id)!.status = 'REVOKED';
  expect(await code(await post(s, blob()))).toBe('ENC_SESSION_EXPIRED');
});

it('REQUIRED: every plain request gets 428, signed in or not; excluded paths pass', async () => {
  env.ENC_POLICY = 'REQUIRED';
  expect((await request(app).post('/api/echo').set('Authorization', token).send({})).status).toBe(428);
  expect((await request(app).post('/api/echo').send({})).status).toBe(428);
  expect((await request(app).get('/api/health')).status).toBe(200); // excluded
  expect((await request(app).get('/api/auth/oauth/google/start')).status).toBe(404); // excluded: reaches the router, not the 428
});

it('anonymous sessions (sign-in, sign-up) work with no token, and ignore any token', async () => {
  const anon = newSession(null);
  const rid = crypto.randomUUID();
  const ok = await post(anon, seal(anon, 'POST', '/api/echo', { body: { email: 'a@b.c' } }, { rid }), null);
  expect(ok.status).toBe(200);
  expect(open(anon, ok, 'POST', rid, '/api/echo')).toEqual({ got: { email: 'a@b.c' }, q: {} });
  expect((await post(anon, seal(anon, 'POST', '/api/echo', {}), 'Bearer junk')).status).toBe(200); // sign-in / refresh send a stale token
});

it('OPTIONAL + required prefixes only enforces those', async () => {
  env.ENC_REQUIRED_PREFIXES = '/api/echo';
  expect((await request(app).post('/api/echo').set('Authorization', token).send({})).status).toBe(428);
  expect((await request(app).get('/api/boom').set('Authorization', token)).status).toBe(403); // plain, allowed
});

it('large payload (about 600 KB) round-trips', async () => {
  const s = newSession();
  const big = 'x'.repeat(600_000);
  const { rid, blob } = sealWithRid(s, 'POST', '/api/echo', { body: { big } });
  const app2 = express();
  app2.use(express.json({ limit: '2mb' }));
  app2.use('/api', requestDecryption, responseEncryption);
  app2.post('/api/echo', (req, res) => res.json({ n: (req.body as { big: string }).big.length }));
  const res = await request(app2).post('/api/echo').set({ 'X-Enc-Session': s.id, Authorization: token }).send({ req: blob });
  expect(res.status).toBe(200);
  expect(open(s, res, 'POST', rid, '/api/echo')).toEqual({ n: 600_000 });
});

it('many different parallel requests all succeed; identical ones only once', async () => {
  const s = newSession();
  const all = await Promise.all(Array.from({ length: 8 }, (_, i) => post(s, seal(s, 'POST', '/api/echo', { body: { i } }))));
  expect(all.every((r) => r.status === 200)).toBe(true);
  const blob = seal(s, 'POST', '/api/echo', { body: {} });
  const same = await Promise.all([1, 2, 3, 4].map(() => post(s, blob)));
  expect(same.filter((r) => r.status === 200)).toHaveLength(1);
});
