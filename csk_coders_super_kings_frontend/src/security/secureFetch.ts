import { decryptJson } from './decryption';
import { buildAad, ENC_VERSION, encryptJson } from './encryption';
import {
  encryptionSupported,
  ensureSession,
  getEncryptionConfig,
  serverNow,
  setServerTime,
} from './encryption-session';
import type { EncryptionSession } from './encryption.types';

const matches = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * The interceptor: drop-in for fetch() on /api calls. The request body becomes exactly { "req": "<base64>" } (GET /
 * DELETE: that string in the X-Enc-Req header, so the URL has the path only) and the session id goes in X-Enc-Session.
 * The answer { "res": "<base64>" } is decrypted and returned as a normal Response, so everything after it
 * (parse(), ApiError, the 401 refresh flow) works unchanged.
 * Falls back to a plain fetch when encryption is off on the server, unsupported here, or the path is excluded.
 * token = null: nobody is signed in (sign-in, sign-up, password reset), so an anonymous session is used.
 */
export async function secureFetch(
  url: string,
  init: RequestInit,
  token: string | null,
  rawFetch: typeof fetch = fetch,
): Promise<Response> {
  const cfg = encryptionSupported() ? await getEncryptionConfig(rawFetch) : null;
  const target = new URL(url, window.location.origin);
  if (!cfg || cfg.excludedPrefixes.some((p) => matches(target.pathname, p)))
    return rawFetch(url, init);
  if (init.body !== undefined && typeof init.body !== 'string') return rawFetch(url, init); // uploads (FormData) stay as they are

  for (let attempt = 0; attempt < 2; attempt++) {
    const got = await ensureSession(token, rawFetch, attempt > 0);
    if (got && 'failure' in got) return got.failure; // 401: the normal refresh-and-retry takes over (signed-in sessions only)
    if (!got) return rawFetch(url, init); // handshake not possible right now: carry on plain

    const { response, retry } = await attemptOnce(target, init, got, rawFetch);
    if (!retry) return response;
  }
  return json(502, {
    error: {
      code: 'ENCRYPTION_FAILED',
      message: 'Could not set up a secure connection. Try again.',
    },
  });
}

async function attemptOnce(
  target: URL,
  init: RequestInit,
  session: EncryptionSession,
  rawFetch: typeof fetch,
) {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  const merchantId = headers.get('X-Merchant-Id') ?? '';
  const path = target.pathname;
  const requestId = crypto.randomUUID();

  // The request id and time are INSIDE the encrypted data, so the GCM tag authenticates them (replay protection)
  const plain = {
    rid: requestId,
    ts: serverNow(),
    body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    query: target.search ? target.search.slice(1) : undefined,
  };
  const blob = await encryptJson(
    plain,
    session.keys.request,
    buildAad({
      version: ENC_VERSION,
      keyId: session.keyId,
      sessionId: session.sessionId,
      direction: 'req',
      method,
      path,
      requestId: '',
      merchantId,
    }),
  );

  headers.set('X-Enc-Session', session.sessionId);
  let body: string | undefined;
  if (init.body === undefined) {
    headers.set('X-Enc-Req', blob); // GET / DELETE: nothing sensitive in the URL
  } else {
    body = JSON.stringify({ req: blob });
    headers.set('Content-Type', 'application/json');
  }

  const res = await rawFetch(`${target.origin}${path}`, { ...init, headers, body });
  const opened = await openResponse(res, session, { method, path, merchantId, requestId });

  if (opened.status === 401 || opened.status === 400) {
    const err = (await opened
      .clone()
      .json()
      .catch(() => null)) as { error?: { code?: string; fields?: Record<string, string> } } | null;
    const code = err?.error?.code;
    // the next attempt asks ensureSession for a fresh session of the same kind (user / anonymous)
    if (code === 'ENC_SESSION_EXPIRED') return { response: opened, retry: true };
    if (code === 'ENC_CLOCK_SKEW') {
      setServerTime(Number(err?.error?.fields?.serverTime));
      return { response: opened, retry: true };
    }
  }
  return { response: opened, retry: false };
}

async function openResponse(
  res: Response,
  session: EncryptionSession,
  ctx: { method: string; path: string; merchantId: string; requestId: string },
) {
  if (res.headers.get('X-Enc') !== '1') return res; // files, streams, and plain answers (errors before the session was proven)
  try {
    const body = (await res.json()) as { res?: unknown };
    if (typeof body.res !== 'string' || Object.keys(body).length !== 1)
      throw new Error('bad answer');
    const data = await decryptJson(
      body.res,
      session.keys.response,
      buildAad({
        version: ENC_VERSION,
        keyId: session.keyId,
        sessionId: session.sessionId,
        direction: 'res',
        method: ctx.method,
        path: ctx.path,
        requestId: ctx.requestId,
        merchantId: ctx.merchantId,
      }),
    );
    return new Response(JSON.stringify(data), {
      status: res.status,
      statusText: res.statusText,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return json(502, {
      error: { code: 'ENCRYPTION_FAILED', message: 'The answer could not be verified.' },
    });
  }
}
