/// <reference types="node" />
import nodeCrypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptJson } from './decryption';
import { buildAad, encryptJson, fromBase64, toBase64 } from './encryption';
import { resetEncryptionConfig } from './encryption-session';
import { secureFetch } from './secureFetch';

// A stand-in for the backend that uses node:crypto exactly as the real server does (ECDH P-256, HKDF-SHA256,
// AES-256-GCM, base64(IV + TAG + DATA)) so this proves the Web Crypto client and the Node server agree on the wire format.
const ecdh = nodeCrypto.createECDH('prime256v1');
ecdh.generateKeys();
const SESSION = '99999999-9999-4999-8999-999999999999';
let clientKeys: { request: Buffer; response: Buffer } | null = null;
const seen = new Set<string>();
const handshakes: { authorization: string | null }[] = [];
const wire: { headers: Headers; body: string | undefined; url: string }[] = [];

const aad = (
  dir: 'req' | 'res',
  method: string,
  path: string,
  requestId: string,
  merchantId: string,
) =>
  buildAad({
    version: 1,
    keyId: 'k1',
    sessionId: SESSION,
    direction: dir,
    method,
    path,
    requestId,
    merchantId,
  });

function fakeServer(opts: { expireOnce?: boolean } = {}) {
  let expire = opts.expireOnce ?? false;
  return vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://localhost');
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...headers },
      });

    if (url.pathname === '/api/security/keys') {
      return json(200, {
        enabled: true,
        policy: 'OPTIONAL',
        version: 1,
        algorithm: 'AES-256-GCM',
        activeKeyId: 'k1',
        excludedPrefixes: ['/api/auth/oauth', '/api/security'],
        serverTime: Date.now(),
      });
    }
    if (url.pathname === '/api/security/session') {
      handshakes.push({ authorization: new Headers(init.headers).get('Authorization') });
      const { clientPublicKey } = JSON.parse(String(init.body)) as { clientPublicKey: string };
      const shared = ecdh.computeSecret(Buffer.from(clientPublicKey, 'base64'));
      const hk = (info: string) =>
        Buffer.from(
          nodeCrypto.hkdfSync('sha256', shared, Buffer.from(SESSION), Buffer.from(info), 32),
        );
      clientKeys = {
        request: hk('spendwise-enc-v1|request'),
        response: hk('spendwise-enc-v1|response'),
      };
      return json(201, {
        sessionId: SESSION,
        keyId: 'k1',
        serverPublicKey: ecdh.getPublicKey().toString('base64'),
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
        serverTime: Date.now(),
      });
    }

    // an API route: open { req }, answer { res }
    const headers = new Headers(init.headers);
    wire.push({
      headers,
      body: typeof init.body === 'string' ? init.body : undefined,
      url: String(input),
    });
    if (!headers.get('X-Enc-Session')) return json(200, { plain: true });
    if (expire) {
      expire = false;
      return json(401, { error: { code: 'ENC_SESSION_EXPIRED' } });
    }

    const method = init.method ?? 'GET';
    const merchant = headers.get('X-Merchant-Id') ?? '';
    const blob = headers.get('X-Enc-Req') ?? (JSON.parse(String(init.body)) as { req: string }).req;
    const raw = Buffer.from(blob, 'base64');
    const d = nodeCrypto.createDecipheriv('aes-256-gcm', clientKeys!.request, raw.subarray(0, 12), {
      authTagLength: 16,
    });
    d.setAAD(Buffer.from(aad('req', method, url.pathname, '', merchant)));
    d.setAuthTag(raw.subarray(12, 28));
    const plain = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString()) as {
      rid: string;
      ts: number;
      body?: unknown;
      query?: string;
    };
    if (seen.has(plain.rid)) return json(409, { error: { code: 'REPLAYED_REQUEST' } });
    seen.add(plain.rid);

    const iv = nodeCrypto.randomBytes(12);
    const c = nodeCrypto.createCipheriv('aes-256-gcm', clientKeys!.response, iv, {
      authTagLength: 16,
    });
    c.setAAD(Buffer.from(aad('res', method, url.pathname, plain.rid, merchant)));
    const data = Buffer.concat([
      c.update(JSON.stringify({ echo: { body: plain.body, query: plain.query } })),
      c.final(),
    ]);
    return json(
      200,
      { res: Buffer.concat([iv, c.getAuthTag(), data]).toString('base64') },
      { 'X-Enc': '1' },
    );
  });
}

beforeEach(() => {
  resetEncryptionConfig();
  seen.clear();
  handshakes.length = 0;
  wire.length = 0;
});

describe('Web Crypto string format', () => {
  it('round-trips, is IV + tag + data in one base64 string, and rejects tampering', async () => {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
      'encrypt',
      'decrypt',
    ]);
    const blob = await encryptJson({ a: [1, 'x'] }, key, 'aad');
    expect(typeof blob).toBe('string');
    expect(fromBase64(blob).length).toBeGreaterThan(12 + 16);
    expect(await decryptJson(blob, key, 'aad')).toEqual({ a: [1, 'x'] });
    await expect(decryptJson(blob, key, 'other')).rejects.toBeDefined();
    for (const at of [0, 12, 28]) {
      const bad = fromBase64(blob);
      bad[at] ^= 1;
      await expect(decryptJson(toBase64(bad), key, 'aad')).rejects.toBeDefined();
    }
    expect((await encryptJson(1, key, 'aad')).slice(0, 16)).not.toBe(
      (await encryptJson(1, key, 'aad')).slice(0, 16),
    ); // new IV each time
  });
});

describe('secureFetch against a Node-crypto server', () => {
  const call = (raw: ReturnType<typeof fakeServer>, path: string, init: RequestInit = {}) =>
    secureFetch(
      `http://localhost/api${path}`,
      { headers: { 'X-Merchant-Id': 'c1' }, ...init },
      'tok',
      raw as unknown as typeof fetch,
    );

  it('sends exactly { req } and reads exactly { res }, and gives the app the original JSON', async () => {
    const raw = fakeServer();
    const res = await call(raw, '/employees', {
      method: 'POST',
      body: JSON.stringify({ employeeCode: 'EMP001', firstName: 'Prakash' }),
    });
    expect(await res.json()).toEqual({
      echo: { body: { employeeCode: 'EMP001', firstName: 'Prakash' } },
    });
    const sent = wire.at(-1)!;
    expect(Object.keys(JSON.parse(sent.body!))).toEqual(['req']);
    expect(sent.body).not.toContain('Prakash'); // nothing readable on the wire
    expect(sent.headers.get('X-Enc-Session')).toBe(SESSION);
  });

  it('puts a GET query inside the encrypted data (string in X-Enc-Req), not the URL', async () => {
    const raw = fakeServer();
    const res = await call(raw, '/people?status=open&limit=5');
    expect(await res.json()).toEqual({ echo: { query: 'status=open&limit=5' } });
    const sent = wire.at(-1)!;
    expect(sent.url).not.toContain('?');
    expect(sent.headers.get('X-Enc-Req')).toBeTruthy();
    expect(sent.body).toBeUndefined();
  });

  it('does one handshake for parallel requests', async () => {
    const raw = fakeServer();
    const all = await Promise.all(
      [1, 2, 3, 4].map((i) =>
        call(raw, '/people', { method: 'POST', body: JSON.stringify({ i }) }),
      ),
    );
    expect((await Promise.all(all.map((r) => r.json()))).map((b) => b.echo.body.i)).toEqual([
      1, 2, 3, 4,
    ]);
    expect(raw.mock.calls.filter(([u]) => String(u).endsWith('/security/session'))).toHaveLength(1);
  });

  it('starts a new session when the server says it ended, and resends', async () => {
    const raw = fakeServer({ expireOnce: true });
    const res = await call(raw, '/people', { method: 'POST', body: JSON.stringify({ a: 1 }) });
    expect(await res.json()).toEqual({ echo: { body: { a: 1 } } });
    expect(raw.mock.calls.filter(([u]) => String(u).endsWith('/security/session'))).toHaveLength(2);
  });

  it('encrypts sign-in too, with an anonymous session made without any token', async () => {
    const raw = fakeServer();
    const res = await secureFetch(
      'http://localhost/api/auth/login',
      { method: 'POST', body: JSON.stringify({ email: 'a@b.c', password: 'pw' }) },
      null,
      raw as unknown as typeof fetch,
    );
    expect(await res.json()).toEqual({ echo: { body: { email: 'a@b.c', password: 'pw' } } });
    expect(handshakes).toEqual([{ authorization: null }]);
    expect(wire.at(-1)!.body).not.toContain('pw'); // the password is not in the request
  });

  it('keeps a signed-in session and an anonymous one apart', async () => {
    const raw = fakeServer();
    await secureFetch(
      'http://localhost/api/auth/login',
      { method: 'POST', body: '{}' },
      null,
      raw as unknown as typeof fetch,
    );
    await call(raw, '/people'); // signed in: its own handshake, with the token
    expect(handshakes).toEqual([{ authorization: null }, { authorization: 'Bearer tok' }]);
  });

  it('leaves browser-opened paths (OAuth redirects) and file uploads alone', async () => {
    const raw = fakeServer();
    const oauth = await call(raw, '/auth/oauth/google/start');
    expect(await oauth.json()).toEqual({ plain: true });
    const upload = await call(raw, '/contracts', { method: 'POST', body: new Blob(['x']) });
    expect(await upload.json()).toEqual({ plain: true });
  });
});
