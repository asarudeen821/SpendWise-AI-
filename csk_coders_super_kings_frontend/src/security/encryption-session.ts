import { API_BASE } from '@/lib/paths';
import { buildAad, ENC_VERSION, fromBase64, toBase64, utf8, encryptJson } from './encryption';
import { decryptJson } from './decryption';
import type { EncryptionConfig, EncryptionSession } from './encryption.types';

/**
 * The encryption session lives in memory only: the AES keys are non-extractable CryptoKeys, never written to
 * localStorage / sessionStorage, and gone on reload (a new handshake is one quick request). The private half of
 * the browser's ECDH key is non-extractable too.
 */
let config: Promise<EncryptionConfig | null> | null = null;
type Made = EncryptionSession | { failure: Response } | null;
/** Two sessions: one for the signed-in user, one anonymous (sign-in, sign-up, password reset: nobody is signed in yet). */
const current: { user: Promise<Made> | null; anon: Promise<Made> | null } = {
  user: null,
  anon: null,
};
/** Server clock minus ours, so the request timestamp is right even when the computer's clock is off. */
let clockOffsetMs = 0;

export const serverNow = (): number => Date.now() + clockOffsetMs;
export const setServerTime = (serverTime: number): void => {
  clockOffsetMs = serverTime - Date.now();
};

export const encryptionSupported = (): boolean =>
  typeof crypto !== 'undefined' &&
  !!crypto.subtle &&
  typeof window !== 'undefined' &&
  window.isSecureContext !== false;

/** Asks the server once whether encryption is on, which paths are left out, and its clock. null = plain requests. */
export function getEncryptionConfig(
  rawFetch: typeof fetch = fetch,
): Promise<EncryptionConfig | null> {
  config ??= rawFetch(`${window.location.origin}${API_BASE}/security/keys`, { cache: 'no-store' })
    .then(async (r) => (r.ok ? ((await r.json()) as EncryptionConfig) : null))
    .then((c) => {
      if (c) setServerTime(c.serverTime);
      return c?.enabled ? c : null;
    })
    .catch(() => null);
  return config;
}

async function handshake(token: string | null, rawFetch: typeof fetch): Promise<Made> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, [
    'deriveBits',
  ]);
  const clientPublicKey = toBase64(await crypto.subtle.exportKey('raw', pair.publicKey));

  let res: Response;
  try {
    res = await rawFetch(`${window.location.origin}${API_BASE}/security/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      credentials: 'include',
      cache: 'no-store',
      body: JSON.stringify({ clientPublicKey }),
    });
  } catch {
    return null;
  }
  if (res.status === 401) return { failure: res }; // the access token needs a refresh: the caller's 401 flow handles it
  if (!res.ok) return null;

  const body = (await res.json()) as {
    sessionId: string;
    keyId: string;
    serverPublicKey: string;
    expiresAt: string;
    serverTime: number;
  };
  setServerTime(body.serverTime);

  const serverKey = await crypto.subtle.importKey(
    'raw',
    fromBase64(body.serverPublicKey),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const shared = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: serverKey },
    pair.privateKey,
    256,
  );
  const hkdf = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const derive = (label: string) =>
    crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: utf8(body.sessionId),
        info: utf8(`spendwise-enc-v${ENC_VERSION}|${label}`),
      },
      hkdf,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  return {
    sessionId: body.sessionId,
    keyId: body.keyId,
    expiresAt: Date.parse(body.expiresAt),
    keys: {
      request: await derive('request'),
      response: await derive('response'),
      utility: await derive('utility'),
    },
  };
}

/**
 * The live session, made on first use: the user's when there is a token, otherwise an anonymous one.
 * Requests that start together share ONE handshake (like the token refresh).
 * `fresh` throws the old one away first, e.g. after the server said it ended.
 */
export async function ensureSession(
  token: string | null,
  rawFetch: typeof fetch = fetch,
  fresh = false,
): Promise<Made> {
  const kind = token ? 'user' : 'anon';
  if (fresh) current[kind] = null;
  current[kind] ??= handshake(token, rawFetch).then((s) => {
    if (!s || 'failure' in s) current[kind] = null; // do not remember a failure
    return s;
  });
  const s = await current[kind];
  if (s && !('failure' in s) && s.expiresAt - 30_000 < serverNow())
    return ensureSession(token, rawFetch, true);
  return s;
}

/** Forget the sessions, e.g. on sign-out. (They also end on their own after their lifetime.) */
export function resetEncryptionSession(): void {
  current.user = null;
  current.anon = null;
}

/** Test hook: forget the cached server config too. */
export function resetEncryptionConfig(): void {
  config = null;
  resetEncryptionSession();
  clockOffsetMs = 0;
}

const utilityAad = (keyId: string, sessionId: string) =>
  buildAad({
    version: ENC_VERSION,
    keyId,
    sessionId,
    direction: 'util',
    method: '',
    path: '',
    requestId: '',
    merchantId: '',
  });

/** Encrypts a single value locally with the session's utility key (same string POST /api/security/encrypt returns in "res"). */
export async function encryptValue(session: EncryptionSession, data: unknown): Promise<string> {
  return encryptJson(data, session.keys.utility, utilityAad(session.keyId, session.sessionId));
}

/** Opens a string made by encryptValue() or POST /api/security/encrypt. */
export async function decryptValue(session: EncryptionSession, blob: string): Promise<unknown> {
  return decryptJson(blob, session.keys.utility, utilityAad(session.keyId, session.sessionId));
}
