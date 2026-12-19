export type Direction = 'req' | 'res' | 'util';

/**
 * What the AES-GCM tag authenticates besides the data (never sent): a message cannot be moved to another
 * route, company, session or direction. `requestId` is '' on requests (it is inside the encrypted data there)
 * and the request's own id on responses.
 */
export interface AadParts {
  version: number;
  keyId: string;
  sessionId: string;
  direction: Direction;
  method: string;
  path: string;
  requestId: string;
  merchantId: string;
}

/** GET /api/security/keys */
export interface EncryptionConfig {
  enabled: boolean;
  policy: 'DISABLED' | 'OPTIONAL' | 'REQUIRED';
  version: number;
  algorithm: string;
  activeKeyId: string | null;
  excludedPrefixes: string[];
  serverTime: number;
}

export interface SessionKeys {
  request: CryptoKey;
  response: CryptoKey;
  utility: CryptoKey;
}

export interface EncryptionSession {
  sessionId: string;
  keyId: string;
  /** ms since epoch */
  expiresAt: number;
  keys: SessionKeys;
}
