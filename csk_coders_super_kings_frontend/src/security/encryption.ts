import type { AadParts } from './encryption.types';

export const ENC_VERSION = 1;
const TAG_BYTES = 16;
const IV_BYTES = 12;

const encoder = new TextEncoder();

export const utf8 = (s: string): Uint8Array<ArrayBuffer> =>
  encoder.encode(s) as Uint8Array<ArrayBuffer>;

export function toBase64(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < arr.length; i += 0x8000)
    bin += String.fromCharCode(...arr.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Must match the server's buildAad exactly: it binds a message to its route, company, session, direction and request. */
export const buildAad = (a: AadParts): string =>
  [
    a.version,
    a.keyId,
    a.sessionId,
    a.direction,
    a.method.toUpperCase(),
    a.path,
    a.requestId,
    a.merchantId,
  ].join('\n');

/**
 * AES-256-GCM with a fresh random 96-bit IV. Web Crypto returns ciphertext + 16-byte tag; the result is
 * base64( IV(12) + AUTH_TAG(16) + ENCRYPTED_DATA ): the only thing that goes on the wire.
 */
export async function encryptJson(data: unknown, key: CryptoKey, aad: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: utf8(aad), tagLength: TAG_BYTES * 8 },
      key,
      utf8(JSON.stringify(data === undefined ? null : data)),
    ),
  );
  const out = new Uint8Array(IV_BYTES + sealed.length);
  out.set(iv, 0);
  out.set(sealed.subarray(sealed.length - TAG_BYTES), IV_BYTES); // tag
  out.set(sealed.subarray(0, sealed.length - TAG_BYTES), IV_BYTES + TAG_BYTES); // data
  return toBase64(out);
}
