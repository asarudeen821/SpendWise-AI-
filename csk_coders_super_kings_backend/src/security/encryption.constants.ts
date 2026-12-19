/** Wire-format and key-derivation constants shared by the API-encryption layer. */
export const ENC_VERSION = 1;
export const ENC_ALGORITHM = 'AES-256-GCM';
export const IV_BYTES = 12;
export const TAG_BYTES = 16;
export const KEY_BYTES = 32;
/** Uncompressed P-256 point: 0x04 || X(32) || Y(32). */
export const EC_PUBLIC_KEY_BYTES = 65;
/** Largest encrypted string accepted (base64 chars). */
export const MAX_DATA_CHARS = 2_000_000;
/** IV + tag + at least one byte of data, as base64. */
export const MIN_BLOB_CHARS = Math.ceil((IV_BYTES + TAG_BYTES + 1) / 3) * 4;

/** HKDF `info` labels. One key per direction, so request and response IVs can never collide. */
export const HKDF_INFO = {
  request: 'spendwise-enc-v1|request',
  response: 'spendwise-enc-v1|response',
  utility: 'spendwise-enc-v1|utility',
} as const;

/**
 * The JSON body of an encrypted request is exactly { "req": "<base64>" } and the answer exactly { "res": "<base64>" }.
 * The session id travels in a header (it only names a session; it is not a secret). GET / DELETE have no body, so
 * the same base64 string goes in the X-Enc-Req header and the URL carries the path only.
 */
export const HEADER_SESSION = 'x-enc-session';
export const HEADER_REQ = 'x-enc-req';

/** Most live encryption sessions one user may hold; the oldest are revoked past this. */
export const MAX_ACTIVE_SESSIONS_PER_USER = 10;

/**
 * Paths that are never encrypted or required to be: the browser opens them itself (OAuth redirects, signed file
 * links), so it cannot encrypt them, or they ARE the encryption endpoints. Everything else, sign-in included, is encrypted.
 */
export const EXCLUDED_PREFIXES = [
  '/api/health',
  '/api/auth/oauth',
  '/api/security',
  '/api/contract-files',
  '/api/execution-files',
  '/api/integrations/oauth',
  '/api/dev',
] as const;
