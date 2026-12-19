import crypto from 'crypto';
import { IV_BYTES, KEY_BYTES, MAX_DATA_CHARS, MIN_BLOB_CHARS, TAG_BYTES } from './encryption.constants';
import { EncryptionError, type AadParts } from './encryption.types';

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** A fresh random 96-bit IV. Never reuse one with the same key. */
export const generateIV = (): Buffer => crypto.randomBytes(IV_BYTES);

/** A random 256-bit key. */
export const generateEncryptionKey = (): Buffer => crypto.randomBytes(KEY_BYTES);

/** Is this a plausible encrypted string (base64, long enough for IV + tag + data, not huge)? Checked before decrypting. */
export function validateEncryptedPayload(payload: unknown): payload is string {
  return (
    typeof payload === 'string' &&
    payload.length >= MIN_BLOB_CHARS &&
    payload.length <= MAX_DATA_CHARS &&
    payload.length % 4 === 0 &&
    BASE64.test(payload)
  );
}

/** The additional authenticated data: binds a message to its route, tenant, direction and request. */
export const buildAad = (a: AadParts): string =>
  [a.version, a.keyId, a.sessionId, a.direction, a.method.toUpperCase(), a.path, a.requestId, a.merchantId].join('\n');

/**
 * AES-256-GCM. A new random IV every call.
 * Returns base64( IV(12) + AUTH_TAG(16) + ENCRYPTED_DATA ): the only thing that goes on the wire.
 */
export function encryptData(data: unknown, encryptionKey: Buffer, aad: string): string {
  if (encryptionKey.length !== KEY_BYTES) throw new EncryptionError();
  const iv = generateIV();
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const plain = Buffer.from(JSON.stringify(data === undefined ? null : data), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

/**
 * Splits IV (first 12 bytes), tag (next 16) and data (the rest), verifies the tag and AAD, and returns the original
 * value. Any failure (bad base64, wrong key, changed bytes, changed AAD, bad JSON) throws the same generic error.
 */
export function decryptData(blob: string, encryptionKey: Buffer, aad: string): unknown {
  try {
    if (!validateEncryptedPayload(blob) || encryptionKey.length !== KEY_BYTES) throw new EncryptionError();
    const raw = Buffer.from(blob, 'base64');
    const iv = raw.subarray(0, IV_BYTES);
    const tag = raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
    const data = raw.subarray(IV_BYTES + TAG_BYTES);
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(data), decipher.final()]);
    return JSON.parse(plain.toString('utf8'));
  } catch {
    throw new EncryptionError();
  }
}
