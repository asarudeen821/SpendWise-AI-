import crypto from 'crypto';
import { env } from '../config/env';

const key = () => Buffer.from(env.TOKEN_ENC_KEY, 'hex');

export interface EncryptedSecret {
  ciphertext: string;
  iv: string;
  authTag: string;
}

/** AES-256-GCM, fresh 96-bit IV per value. Used for stored connector tokens. */
export function encryptSecret(plain: string): EncryptedSecret {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
}

export function decryptSecret(s: EncryptedSecret): string {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(s.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(s.authTag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(s.ciphertext, 'base64')), decipher.final()]).toString('utf8');
}

/** Single-string form ("iv.tag.ciphertext") for one-column storage, e.g. User.totpSecret. */
export function sealSecret(plain: string): string {
  const { iv, authTag, ciphertext } = encryptSecret(plain);
  return [iv, authTag, ciphertext].join('.');
}

export function openSecret(sealed: string): string {
  const [iv, authTag, ciphertext] = sealed.split('.');
  return decryptSecret({ iv, authTag, ciphertext });
}
