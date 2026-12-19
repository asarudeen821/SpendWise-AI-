import crypto from 'crypto';
import request from 'supertest';
import app from '../app';
import { env } from '../config/env';
import { EncryptionSession } from '../models';
import { buildAad, decryptData, encryptData } from '../security/encryption.service';
import type { SessionKeys } from '../security/encryption.types';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type TestUser = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
let alice: TestUser;
let bob: TestUser;

/** A browser stand-in: does the handshake, then sends { req } / reads { res } like src/security in the web app. */
class Client {
  keys!: SessionKeys;
  sessionId!: string;
  keyId!: string;
  lastRid = '';
  /** user = null: an anonymous client (before sign-in) */
  constructor(private user: TestUser | null, private merchantId = '') {}
  private auth() { return this.user ? { Authorization: bearer(this.user) } : {}; }

  async connect(merchantId?: string) {
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.generateKeys();
    const res = await request(app)
      .post('/api/security/session')
      .set(this.auth())
      .send({ clientPublicKey: ecdh.getPublicKey().toString('base64'), ...(merchantId ? { merchantId } : {}) });
    if (res.status !== 201) throw new Error(`handshake ${res.status} ${JSON.stringify(res.body)}`);
    this.sessionId = res.body.sessionId;
    this.keyId = res.body.keyId;
    const shared = ecdh.computeSecret(Buffer.from(res.body.serverPublicKey, 'base64'));
    const hk = (info: string) => Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.from(this.sessionId), Buffer.from(info), 32));
    this.keys = { request: hk('spendwise-enc-v1|request'), response: hk('spendwise-enc-v1|response'), utility: hk('spendwise-enc-v1|utility') };
    return this;
  }

  /** The one base64 string: IV + tag + data of { rid, ts, body, query }. */
  seal(method: string, path: string, plain: { body?: unknown; query?: string } = {}, o: { rid?: string; ts?: number; key?: Buffer } = {}): string {
    this.lastRid = o.rid ?? crypto.randomUUID();
    return encryptData({ rid: this.lastRid, ts: o.ts ?? Date.now(), ...plain }, o.key ?? this.keys.request,
      buildAad({ version: 1, keyId: this.keyId, sessionId: this.sessionId, direction: 'req', method, path, requestId: '', merchantId: this.merchantId }));
  }

  private headers(blob?: string) {
    return { ...this.auth(), 'X-Enc-Session': this.sessionId, ...(blob ? { 'X-Enc-Req': blob } : {}), ...(this.merchantId ? { 'X-Merchant-Id': this.merchantId } : {}) };
  }

  /** GET: the string travels in the X-Enc-Req header (the URL has the path only). */
  get(path: string, blob?: string) {
    return request(app).get(path).set(this.headers(blob ?? this.seal('GET', path)));
  }

  /** POST: the body is exactly { req }. */
  post(path: string, body: unknown, blob?: string) {
    return request(app).post(path).set(this.headers()).send({ req: blob ?? this.seal('POST', path, { body }) });
  }

  open(res: request.Response, method: string, path: string, rid = this.lastRid) {
    return decryptData(res.body.res, this.keys.response, buildAad({
      version: 1, keyId: this.keyId, sessionId: this.sessionId, direction: 'res', method, path, requestId: rid, merchantId: this.merchantId,
    }));
  }
}

const COUNTS = '/api/nav/counts';
const flip = (blob: string, at: number) => { const b = Buffer.from(blob, 'base64'); b[at] ^= 1; return b.toString('base64'); };

beforeAll(async () => {
  acme = await createCompany('enc-acme');
  nova = await createCompany('enc-nova');
  alice = await createUser({ memberships: [{ merchantId: acme.id, role: 'VIEWER' }] });
  bob = await createUser({ memberships: [{ merchantId: nova.id, role: 'VIEWER' }] });
});
afterAll(async () => {
  await EncryptionSession.deleteMany({ $or: [{ userId: { $in: [alice.id, bob.id] } }, { userId: null }] });
  await cleanup([acme.id, nova.id], [alice.id, bob.id]);
  await closeDb();
});
afterEach(() => { env.ENC_POLICY = 'DISABLED'; env.ENC_REQUIRED_PREFIXES = undefined; });

describe('policy DISABLED (the default)', () => {
  it('leaves normal requests exactly as they were', async () => {
    const res = await request(app).get(COUNTS).set({ Authorization: bearer(alice), 'X-Merchant-Id': acme.id });
    expect(res.status).toBe(200);
    expect(res.headers['x-enc']).toBeUndefined();
  });

  it('offers no sessions and says so on /keys', async () => {
    const keys = await request(app).get('/api/security/keys');
    expect(keys.body.enabled).toBe(false);
    const res = await request(app).post('/api/security/session').set('Authorization', bearer(alice)).send({ clientPublicKey: 'A'.repeat(87) + '=' });
    expect(res.status).toBe(503);
  });
});

describe('encrypted requests and responses: { req } in, { res } out', () => {
  beforeEach(() => { env.ENC_POLICY = 'OPTIONAL'; });

  it('handshake needs a valid public key (and a valid JWT if one is sent)', async () => {
    expect((await request(app).post('/api/security/session').send({})).status).toBe(400);
    expect((await request(app).post('/api/security/session').set('Authorization', 'Bearer nope').send({})).status).toBe(401);
    const bad = await request(app).post('/api/security/session').set('Authorization', bearer(alice)).send({ clientPublicKey: 'A'.repeat(87) + '=' });
    expect(bad.status).toBe(400);
  });

  it('an encrypted GET is decrypted, and the answer is exactly { res }', async () => {
    const c = await new Client(alice, acme.id).connect();
    const res = await c.get(COUNTS);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(['res']);
    expect(res.headers['x-enc']).toBe('1');
    expect(res.headers['cache-control']).toBe('no-store');
    const plain = c.open(res, 'GET', COUNTS);
    expect(plain).toEqual((await request(app).get(COUNTS).set({ Authorization: bearer(alice), 'X-Merchant-Id': acme.id })).body);
  });

  it('plain requests still work under OPTIONAL', async () => {
    const res = await request(app).get(COUNTS).set({ Authorization: bearer(alice), 'X-Merchant-Id': acme.id });
    expect(res.status).toBe(200);
  });

  it('anonymous sessions (before sign-in) work without a token and are stored without a user', async () => {
    const c = await new Client(null).connect();
    const row = await EncryptionSession.findById(c.sessionId);
    expect(row?.userId).toBeNull();
    // decrypted fine; then the app's own `auth` answers 401 (no token), and that answer is encrypted too
    const res = await c.get(COUNTS);
    expect(res.status).toBe(401);
    expect(Object.keys(res.body)).toEqual(['res']);
    expect((c.open(res, 'GET', COUNTS) as { error: { code: string } }).error.code).toBe('UNAUTHORIZED');
    // pinning an anonymous session to a company is refused
    const pin = await request(app).post('/api/security/session').send({ clientPublicKey: crypto.createECDH('prime256v1').generateKeys().toString('base64'), merchantId: acme.id });
    expect(pin.status).toBe(400);
  });

  it('errors from the app come back encrypted too, with their status', async () => {
    const c = await new Client(alice, nova.id).connect(); // alice is not a member of nova
    const res = await c.get(COUNTS);
    expect(res.status).toBe(403);
    expect(Object.keys(res.body)).toEqual(['res']);
    expect((c.open(res, 'GET', COUNTS) as { error: { code: string } }).error.code).toBe('FORBIDDEN');
  });

  it('rejects a replayed request (same request id), and the refusal is encrypted', async () => {
    const c = await new Client(alice, acme.id).connect();
    const blob = c.seal('GET', COUNTS, {}, { rid: crypto.randomUUID() });
    const rid = c.lastRid;
    expect((await c.get(COUNTS, blob)).status).toBe(200);
    const again = await c.get(COUNTS, blob);
    expect(again.status).toBe(409);
    expect((c.open(again, 'GET', COUNTS, rid) as { error: { code: string } }).error.code).toBe('REPLAYED_REQUEST');
  });

  it('only one of several identical parallel requests wins', async () => {
    const c = await new Client(alice, acme.id).connect();
    const blob = c.seal('GET', COUNTS);
    const results = await Promise.all([1, 2, 3, 4].map(() => c.get(COUNTS, blob)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  });

  it('many different parallel requests all work', async () => {
    const c = await new Client(alice, acme.id).connect();
    const results = await Promise.all(Array.from({ length: 6 }, () => c.get(COUNTS)));
    expect(results.every((r) => r.status === 200)).toBe(true);
  });

  it('rejects a changed IV / tag / data, a wrong key and a moved route', async () => {
    const c = await new Client(alice, acme.id).connect();
    for (const at of [0, 12, 28]) {
      const res = await c.get(COUNTS, flip(c.seal('GET', COUNTS), at));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('ENCRYPTION_FAILED');
    }
    expect((await c.get(COUNTS, c.seal('GET', COUNTS, {}, { key: crypto.randomBytes(32) }))).body.error.code).toBe('ENCRYPTION_FAILED');
    expect((await c.get(COUNTS, c.seal('GET', '/api/nav/other'))).status).toBe(400); // made for another path
  });

  it('rejects a missing, malformed or padded request', async () => {
    const c = await new Client(alice, acme.id).connect();
    const h = { Authorization: bearer(alice), 'X-Enc-Session': c.sessionId };
    expect((await request(app).get(COUNTS).set(h)).status).toBe(400); // no req at all
    expect((await request(app).get(COUNTS).set({ ...h, 'X-Enc-Req': 'not base64!' })).status).toBe(400);
    expect((await request(app).post('/api/auth/logout').set(h).send({ req: c.seal('POST', '/api/auth/logout'), version: 1 })).status).toBe(400); // anything besides req
  });

  it('rejects a stale timestamp; the refusal is encrypted and carries the server time', async () => {
    const c = await new Client(alice, acme.id).connect();
    const res = await c.get(COUNTS, c.seal('GET', COUNTS, {}, { ts: Date.now() - 3600_000 }));
    expect(res.status).toBe(400);
    const err = c.open(res, 'GET', COUNTS) as { error: { code: string; fields: { serverTime: string } } };
    expect(err.error.code).toBe('ENC_CLOCK_SKEW');
    expect(Number(err.error.fields.serverTime)).toBeGreaterThan(Date.now() - 5000);
  });

  it('rejects an invalid JWT', async () => {
    const c = await new Client(alice, acme.id).connect();
    const res = await c.get(COUNTS).set('Authorization', 'Bearer nope');
    expect(res.status).toBe(401);
  });

  it('ends with an expired or revoked session (plain answer: no session to encrypt with)', async () => {
    const expired = await new Client(alice, acme.id).connect();
    await EncryptionSession.updateOne({ _id: expired.sessionId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const r1 = await expired.get(COUNTS);
    expect(r1.status).toBe(401);
    expect(r1.body.error.code).toBe('ENC_SESSION_EXPIRED');

    const revoked = await new Client(alice, acme.id).connect();
    const del = await request(app).delete(`/api/security/session/${revoked.sessionId}`).set('Authorization', bearer(alice));
    expect(del.status).toBe(204);
    expect((await revoked.get(COUNTS)).body.error.code).toBe('ENC_SESSION_EXPIRED');
  });

  it("another user cannot use, or end, someone else's session", async () => {
    const c = await new Client(alice, acme.id).connect();
    const stolen = Object.assign(new Client(bob, acme.id), { keys: c.keys, sessionId: c.sessionId, keyId: c.keyId });
    expect((await stolen.get(COUNTS)).body.error.code).toBe('ENC_SESSION_EXPIRED');
    const del = await request(app).delete(`/api/security/session/${c.sessionId}`).set('Authorization', bearer(bob));
    expect(del.status).toBe(404);
  });

  it('keeps tenant isolation: the company header is part of what is authenticated', async () => {
    const c = await new Client(alice, acme.id).connect();
    const blob = c.seal('GET', COUNTS); // made for acme
    const res = await request(app).get(COUNTS).set({ Authorization: bearer(alice), 'X-Enc-Session': c.sessionId, 'X-Enc-Req': blob, 'X-Merchant-Id': nova.id });
    expect(res.status).toBe(400); // header swapped after encryption: the tag no longer matches
  });

  it('a session pinned to a company refuses another one', async () => {
    const c = await new Client(alice, nova.id).connect(acme.id);
    expect((await c.get(COUNTS)).status).toBe(403);
    const notMember = await request(app).post('/api/security/session').set('Authorization', bearer(alice))
      .send({ clientPublicKey: crypto.createECDH('prime256v1').generateKeys().toString('base64'), merchantId: nova.id });
    expect(notMember.status).toBe(403);
  });

  it('a large payload is refused cleanly (over the JSON body limit), not crashed on', async () => {
    const c = await new Client(alice, acme.id).connect();
    const res = await c.post('/api/auth/logout', { big: 'x'.repeat(1_500_000) });
    expect(res.status).toBe(413);
  });
});

describe('policy REQUIRED', () => {
  it('refuses every plain request, signed in or not; excluded paths still work', async () => {
    env.ENC_POLICY = 'REQUIRED';
    const plain = await request(app).get(COUNTS).set({ Authorization: bearer(alice), 'X-Merchant-Id': acme.id });
    expect(plain.status).toBe(428);
    expect(plain.body.error.code).toBe('ENCRYPTION_REQUIRED');
    expect((await request(app).get('/api/health')).status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email: 'a@b.c', password: 'x' })).status).toBe(428);
    expect((await request(app).get(COUNTS)).status).toBe(428); // no token either: sign-in is encrypted too
    const c = await new Client(alice, acme.id).connect();
    expect((await c.get(COUNTS)).status).toBe(200);
  });

  it('can be required for chosen prefixes only', async () => {
    env.ENC_POLICY = 'OPTIONAL';
    env.ENC_REQUIRED_PREFIXES = '/api/nav';
    const plain = await request(app).get(COUNTS).set({ Authorization: bearer(alice), 'X-Merchant-Id': acme.id });
    expect(plain.status).toBe(428);
  });
});

describe('utility API (encrypt / decrypt a value)', () => {
  beforeEach(() => { env.ENC_POLICY = 'OPTIONAL'; });

  it('round-trips a value under your own session: { res } out, { req } back in', async () => {
    const c = await new Client(alice).connect();
    const enc = await request(app).post('/api/security/encrypt').set('Authorization', bearer(alice)).send({ sessionId: c.sessionId, data: { hello: 'world' } });
    expect(enc.status).toBe(200);
    expect(Object.keys(enc.body)).toEqual(['res']);
    expect(enc.body.res).not.toContain('hello');
    const dec = await request(app).post('/api/security/decrypt').set('Authorization', bearer(alice)).send({ sessionId: c.sessionId, req: enc.body.res });
    expect(dec.body).toEqual({ data: { hello: 'world' } });
  });

  it('refuses tampered values and other people’s sessions', async () => {
    const c = await new Client(alice).connect();
    const enc = await request(app).post('/api/security/encrypt').set('Authorization', bearer(alice)).send({ sessionId: c.sessionId, data: 'x' });
    const bad = await request(app).post('/api/security/decrypt').set('Authorization', bearer(alice)).send({ sessionId: c.sessionId, req: flip(enc.body.res, 12) });
    expect(bad.status).toBe(400);
    const other = await request(app).post('/api/security/decrypt').set('Authorization', bearer(bob)).send({ sessionId: c.sessionId, req: enc.body.res });
    expect(other.status).toBe(401);
    expect((await request(app).post('/api/security/decrypt').send({ sessionId: c.sessionId, req: enc.body.res })).status).toBe(401);
  });

  it('is a 404 when switched off', async () => {
    const c = await new Client(alice).connect();
    env.ENC_UTILITY_API = 'off';
    try {
      const res = await request(app).post('/api/security/encrypt').set('Authorization', bearer(alice)).send({ sessionId: c.sessionId, data: 1 });
      expect(res.status).toBe(404);
    } finally {
      env.ENC_UTILITY_API = undefined;
    }
  });
});

describe('key rotation', () => {
  it('a session keeps working while its key is in the ring, and ends when the key is removed', async () => {
    env.ENC_POLICY = 'OPTIONAL';
    const c = await new Client(alice, acme.id).connect();
    expect((await c.get(COUNTS)).status).toBe(200);
    await EncryptionSession.updateOne({ _id: c.sessionId }, { $set: { keyId: 'retired-key' } }); // its key is no longer in ENC_KEYS
    c.keyId = 'retired-key';
    expect((await c.get(COUNTS)).body.error.code).toBe('ENC_SESSION_EXPIRED');
    const again = await new Client(alice, acme.id).connect(); // a new session uses the active key
    expect((await again.get(COUNTS)).status).toBe(200);
  });
});

describe('a mid-flight database failure', () => {
  it('does not leave a session behind when the transaction fails', async () => {
    env.ENC_POLICY = 'OPTIONAL';
    const before = await EncryptionSession.countDocuments({ userId: alice.id });
    const spy = jest.spyOn(EncryptionSession, 'find').mockImplementationOnce(
      () => ({ sort: () => ({ select: () => Promise.reject(new Error('db down')) }) }) as never,
    );
    const res = await request(app).post('/api/security/session').set('Authorization', bearer(alice))
      .send({ clientPublicKey: crypto.createECDH('prime256v1').generateKeys().toString('base64') });
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(await EncryptionSession.countDocuments({ userId: alice.id })).toBe(before);
  });
});
