import crypto from 'crypto';
import { env } from '../config/env';

/**
 * Short-lived links to a contract's document. A browser can't send the Bearer token on a plain
 * link, so GET /api/contracts/:id/file (signed in) answers with one of these, and the link itself
 * is public until it expires. The token names the company and the file and is HMAC-signed, so it
 * can't be edited to reach another company's file.
 */

export const FILE_URL_TTL_SECONDS = 10 * 60;
export const FILE_URL_PREFIX = '/api/contract-files/';

// A key of its own (derived), so a file link can never be confused with an access token.
const key = () => crypto.createHash('sha256').update(`spendwise:contract-file-url:${env.JWT_SECRET}`).digest();

const mac = (payload: string) => crypto.createHmac('sha256', key()).update(payload).digest('base64url');

export interface FileClaims {
  fileKey: string;
  merchantId: string;
  /** Unix seconds. */
  exp: number;
}

export function signFileToken(fileKey: string, merchantId: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + FILE_URL_TTL_SECONDS;
  const payload = Buffer.from(JSON.stringify({ k: fileKey, m: merchantId, e: exp })).toString('base64url');
  return { token: `${payload}.${mac(payload)}`, expiresAt: new Date(exp * 1000) };
}

export function signedFileUrl(fileKey: string, merchantId: string, now = Date.now()) {
  const { token, expiresAt } = signFileToken(fileKey, merchantId, now);
  return { url: `${FILE_URL_PREFIX}${token}`, expiresAt };
}

/** The claims, 'expired', or null when the token was not made by this server. */
export function verifyFileToken(token: string, now = Date.now()): FileClaims | 'expired' | null {
  const [payload, sig, extra] = token.split('.');
  if (!payload || !sig || extra !== undefined) return null;
  const expected = Buffer.from(mac(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const { k, m, e } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (typeof k !== 'string' || typeof m !== 'string' || typeof e !== 'number') return null;
    if (e * 1000 <= now) return 'expired';
    return { fileKey: k, merchantId: m, exp: e };
  } catch {
    return null;
  }
}
