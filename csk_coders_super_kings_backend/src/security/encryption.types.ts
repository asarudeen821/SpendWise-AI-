export type Direction = 'req' | 'res' | 'util';
export type EncryptionPolicy = 'DISABLED' | 'OPTIONAL' | 'REQUIRED';

/**
 * What the AES-GCM tag authenticates besides the data (additional authenticated data, never sent):
 * a message cannot be moved to another route, company, session or direction.
 * `requestId` is '' on requests (it is inside the encrypted data there) and the request's id on responses.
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

export interface SessionKeys {
  request: Buffer;
  response: Buffer;
  utility: Buffer;
}

/** What the middleware keeps on the request after a successful decryption. */
export interface EncryptionContext {
  sessionId: string;
  keyId: string;
  requestId: string;
  keys: SessionKeys;
  method: string;
  path: string;
  merchantId: string;
}

/**
 * What is inside an encrypted request. The replay metadata (rid, ts) is part of the encrypted data, so the
 * GCM tag authenticates it.
 */
export interface RequestPlain {
  rid: string;
  ts: number;
  body?: unknown;
  /** The raw query string, without "?". */
  query?: string;
}

/** Thrown for every crypto failure; carries no detail on purpose. */
export class EncryptionError extends Error {
  constructor() {
    super('Encryption failure');
  }
}
