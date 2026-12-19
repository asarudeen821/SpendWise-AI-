import crypto from 'crypto';
import { env } from '../config/env';
import { logger } from '../lib/logger';
import { EC_PUBLIC_KEY_BYTES, HKDF_INFO, KEY_BYTES } from './encryption.constants';
import { EncryptionError, type SessionKeys } from './encryption.types';

/**
 * Server key pairs (ECDH P-256). Private keys come from ENC_KEYS (environment / secrets manager),
 * never from the database. A session stores only its key id and the client's PUBLIC key; any instance
 * can re-derive the session keys from those, so no secret key is ever stored.
 */
interface RingKey {
  id: string;
  ecdh: crypto.ECDH;
  publicKey: Buffer;
}

let ring: Map<string, RingKey> | null = null;
let activeId = '';

function loadRing(): Map<string, RingKey> {
  const keys = new Map<string, RingKey>();
  const add = (id: string, priv: Buffer) => {
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.setPrivateKey(priv);
    keys.set(id, { id, ecdh, publicKey: ecdh.getPublicKey() });
  };

  if (env.ENC_KEYS) {
    try {
      const parsed = JSON.parse(env.ENC_KEYS) as Record<string, string>;
      for (const [id, b64] of Object.entries(parsed)) {
        const priv = Buffer.from(b64, 'base64');
        if (priv.length !== 32 || !/^[\w.-]{1,64}$/.test(id)) throw new Error('bad key');
        add(id, priv);
      }
    } catch {
      logger.error('ENC_KEYS is not valid (expected JSON {"key-id":"<base64 32-byte private key>"}); encryption is unavailable');
      keys.clear();
    }
  } else if (env.NODE_ENV !== 'production') {
    // Development convenience only: a key pair that lives in memory until the process restarts.
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.generateKeys();
    keys.set('dev-ephemeral', { id: 'dev-ephemeral', ecdh, publicKey: ecdh.getPublicKey() });
    logger.warn('ENC_KEYS not set: using a temporary in-memory encryption key (development only)');
  }

  activeId = keys.has(env.ENC_ACTIVE_KEY_ID ?? '') ? (env.ENC_ACTIVE_KEY_ID as string) : ([...keys.keys()].at(-1) ?? '');
  return keys;
}

const getRing = () => (ring ??= loadRing());

/** For tests: re-read ENC_KEYS. */
export function resetKeyring(): void {
  ring = null;
  derivedCache.clear();
}

export const isEncryptionConfigured = (): boolean => getRing().size > 0;
export const activeKeyId = (): string => (getRing(), activeId);
export const hasKey = (keyId: string): boolean => getRing().has(keyId);

export function publicKeys(): { keyId: string; publicKey: string; active: boolean }[] {
  return [...getRing().values()].map((k) => ({
    keyId: k.id,
    publicKey: k.publicKey.toString('base64'),
    active: k.id === activeId,
  }));
}

/** Is this a usable client public key (a point on P-256)? */
export function isValidClientPublicKey(raw: Buffer): boolean {
  if (raw.length !== EC_PUBLIC_KEY_BYTES || raw[0] !== 0x04) return false;
  try {
    const key = [...getRing().values()][0];
    key?.ecdh.computeSecret(raw); // throws for a point that is not on the curve
    return Boolean(key);
  } catch {
    return false;
  }
}

// Derived keys are cached in memory only (a speed-up; they can always be re-derived).
const derivedCache = new Map<string, SessionKeys>();
const CACHE_MAX = 2000;

/** ECDH with the session's server key, then HKDF-SHA256 into one AES key per direction. */
export function deriveSessionKeys(keyId: string, clientPublicKey: Buffer, sessionId: string): SessionKeys {
  const hit = derivedCache.get(sessionId);
  if (hit) return hit;
  const key = getRing().get(keyId);
  if (!key) throw new EncryptionError();
  let shared: Buffer;
  try {
    shared = key.ecdh.computeSecret(clientPublicKey);
  } catch {
    throw new EncryptionError();
  }
  const salt = Buffer.from(sessionId, 'utf8');
  const derive = (info: string) => Buffer.from(crypto.hkdfSync('sha256', shared, salt, Buffer.from(info, 'utf8'), KEY_BYTES));
  const keys: SessionKeys = {
    request: derive(HKDF_INFO.request),
    response: derive(HKDF_INFO.response),
    utility: derive(HKDF_INFO.utility),
  };
  if (derivedCache.size >= CACHE_MAX) derivedCache.delete(derivedCache.keys().next().value as string);
  derivedCache.set(sessionId, keys);
  return keys;
}

export const forgetSession = (sessionId: string): void => void derivedCache.delete(sessionId);
