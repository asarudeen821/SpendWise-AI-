import { fromBase64 } from './encryption';

const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Splits IV (first 12 bytes), tag (next 16) and data (the rest), verifies the tag and AAD, and returns the original
 * value. Throws when anything was changed.
 */
export async function decryptJson(blob: string, key: CryptoKey, aad: string): Promise<unknown> {
  const raw = fromBase64(blob);
  if (raw.length <= IV_BYTES + TAG_BYTES) throw new Error('too short');
  const iv = raw.subarray(0, IV_BYTES);
  const tag = raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const data = raw.subarray(IV_BYTES + TAG_BYTES);
  const sealed = new Uint8Array(data.length + TAG_BYTES); // Web Crypto wants data + tag
  sealed.set(data);
  sealed.set(tag, data.length);
  const plain = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: new TextEncoder().encode(aad),
      tagLength: TAG_BYTES * 8,
    },
    key,
    sealed,
  );
  return JSON.parse(new TextDecoder().decode(plain));
}
