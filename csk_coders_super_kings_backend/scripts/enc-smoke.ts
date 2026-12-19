import crypto from 'crypto';

/**
 * Smoke test for API encryption against a running server.
 *   Signed-in cases:  BASE=http://localhost:4000 TOKEN=<access jwt> MERCHANT=<company uuid> npx tsx scripts/enc-smoke.ts
 *   Anonymous cases (sign-in) only:  BASE=http://localhost:4000 npx tsx scripts/enc-smoke.ts
 * Server must have ENC_POLICY=OPTIONAL (or REQUIRED) and ENC_KEYS set. Prints PASS / FAIL per case.
 *
 * Wire format: request { "req": "<base64>" } (GET: the same string in the X-Enc-Req header) with the session id in
 * X-Enc-Session; answer { "res": "<base64>" }. The base64 is IV(12) + AUTH_TAG(16) + ENCRYPTED_DATA.
 */
const BASE = process.env.BASE ?? 'http://localhost:4000';
const TOKEN = process.env.TOKEN ?? '';
const MERCHANT = process.env.MERCHANT ?? '';
const PATH = process.env.ENC_PATH ?? '/api/nav/counts'; // any signed-in GET that returns JSON

const aad = (p: { keyId: string; sessionId: string; dir: string; method: string; path: string; requestId: string; merchantId: string }) =>
  [1, p.keyId, p.sessionId, p.dir, p.method, p.path, p.requestId, p.merchantId].join('\n');

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  ok ? pass++ : fail++;
};

class Session {
  reqKey!: Buffer;
  resKey!: Buffer;
  sessionId!: string;
  keyId!: string;
  constructor(readonly token: string | null) {}

  async connect() {
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.generateKeys();
    const r = await fetch(`${BASE}/api/security/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}) },
      body: JSON.stringify({ clientPublicKey: ecdh.getPublicKey().toString('base64') }),
    });
    const hs = (await r.json()) as { sessionId: string; keyId: string; serverPublicKey: string };
    if (r.status !== 201) return { status: r.status, body: hs };
    this.sessionId = hs.sessionId;
    this.keyId = hs.keyId;
    const shared = ecdh.computeSecret(Buffer.from(hs.serverPublicKey, 'base64'));
    const hk = (info: string) => Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.from(hs.sessionId), Buffer.from(info), 32));
    this.reqKey = hk('spendwise-enc-v1|request');
    this.resKey = hk('spendwise-enc-v1|response');
    return { status: 201, body: hs };
  }

  seal(method: string, path: string, plain: object = {}, o: { rid?: string; ts?: number; merchant?: string } = {}) {
    const rid = o.rid ?? crypto.randomUUID();
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', this.reqKey, iv, { authTagLength: 16 });
    c.setAAD(Buffer.from(aad({ keyId: this.keyId, sessionId: this.sessionId, dir: 'req', method, path, requestId: '', merchantId: o.merchant ?? '' })));
    const data = Buffer.concat([c.update(JSON.stringify({ rid, ts: o.ts ?? Date.now(), ...plain })), c.final()]);
    return { rid, blob: Buffer.concat([iv, c.getAuthTag(), data]).toString('base64') };
  }

  open(res: string, method: string, path: string, rid: string, merchant = '') {
    const raw = Buffer.from(res, 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', this.resKey, raw.subarray(0, 12), { authTagLength: 16 });
    d.setAAD(Buffer.from(aad({ keyId: this.keyId, sessionId: this.sessionId, dir: 'res', method, path, requestId: rid, merchantId: merchant })));
    d.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString());
  }

  headers(extra: Record<string, string> = {}) {
    return { 'X-Enc-Session': this.sessionId, ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}), ...extra };
  }
}

const flip = (b64: string, at: number) => { const b = Buffer.from(b64, 'base64'); b[at] ^= 1; return b.toString('base64'); };
const codeOf = async (r: Response) => ((await r.json()) as { error?: { code?: string } }).error?.code;

async function anonymousCases() {
  const s = new Session(null);
  const h = await s.connect();
  check('anonymous handshake (no token) returns 201', h.status === 201, JSON.stringify(h.body));
  if (h.status !== 201) return;

  const send = (blob: string) =>
    fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...s.headers() }, body: JSON.stringify({ req: blob }) });
  const { rid, blob } = s.seal('POST', '/api/auth/login', { body: { email: 'nobody@example.com', password: 'secret-pw' } });
  check('password is not on the wire', !JSON.stringify({ req: blob }).includes('secret-pw'));
  const res = await send(blob);
  const body = (await res.json()) as { res?: string };
  check('login answer is exactly { res } with X-Enc: 1', Object.keys(body).join() === 'res' && res.headers.get('x-enc') === '1', JSON.stringify(Object.keys(body)));
  check('login answer decrypts (wrong password, 401)', res.status === 401 && s.open(body.res!, 'POST', '/api/auth/login', rid).error?.code === 'UNAUTHORIZED', String(res.status));
  check('replay is refused (409)', (await send(blob)).status === 409);
  const t = s.seal('POST', '/api/auth/login', { body: {} });
  check('modified data is refused (ENCRYPTION_FAILED)', (await codeOf(await send(flip(t.blob, 28)))) === 'ENCRYPTION_FAILED');
}

async function signedInCases() {
  const s = new Session(TOKEN);
  const h = await s.connect();
  check('handshake returns 201', h.status === 201, `${h.status} ${JSON.stringify(h.body)}`);
  if (h.status !== 201) return;

  const send = (blob: string, merchant = MERCHANT) =>
    fetch(`${BASE}${PATH}`, { headers: s.headers({ 'X-Merchant-Id': merchant, 'X-Enc-Req': blob }) });

  const ok = s.seal('GET', PATH, {}, { merchant: MERCHANT });
  const res = await send(ok.blob);
  const body = (await res.json()) as { res?: string };
  check('encrypted GET answers 200, exactly { res }, X-Enc: 1', res.status === 200 && Object.keys(body).join() === 'res' && res.headers.get('x-enc') === '1', String(res.status));
  check('Cache-Control: no-store', res.headers.get('cache-control') === 'no-store');
  try {
    check('answer decrypts to JSON', typeof s.open(body.res!, 'GET', PATH, ok.rid, MERCHANT) === 'object');
  } catch (e) {
    check('answer decrypts to JSON', false, (e as Error).message);
  }

  const again = await send(ok.blob);
  check('replayed request id is refused (409)', again.status === 409, String(again.status));
  const t = () => s.seal('GET', PATH, {}, { merchant: MERCHANT }).blob;
  check('modified IV is refused', (await codeOf(await send(flip(t(), 0)))) === 'ENCRYPTION_FAILED');
  check('modified auth tag is refused', (await codeOf(await send(flip(t(), 12)))) === 'ENCRYPTION_FAILED');
  check('modified data is refused', (await codeOf(await send(flip(t(), 28)))) === 'ENCRYPTION_FAILED');
  check('request made for another path is refused', (await codeOf(await send(s.seal('GET', '/api/nav/other', {}, { merchant: MERCHANT }).blob))) === 'ENCRYPTION_FAILED');
  check('company header changed after encrypting is refused', (await codeOf(await send(t(), crypto.randomUUID()))) === 'ENCRYPTION_FAILED');

  const stale = s.seal('GET', PATH, {}, { merchant: MERCHANT, ts: Date.now() - 3_600_000 });
  const sr = await send(stale.blob);
  const srBody = (await sr.json()) as { res?: string };
  check('stale timestamp is refused (encrypted ENC_CLOCK_SKEW)', sr.status === 400 && s.open(srBody.res!, 'GET', PATH, stale.rid, MERCHANT).error?.code === 'ENC_CLOCK_SKEW');

  const del = await fetch(`${BASE}/api/security/session/${s.sessionId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${TOKEN}` } });
  check('session can be ended (204)', del.status === 204, String(del.status));
  check('ended session is refused (ENC_SESSION_EXPIRED)', (await codeOf(await send(t()))) === 'ENC_SESSION_EXPIRED');
}

async function main() {
  await anonymousCases();
  if (TOKEN && MERCHANT) await signedInCases();
  else console.log('(skipping signed-in cases: set TOKEN and MERCHANT)');
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
