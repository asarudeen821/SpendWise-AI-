import type { Request, RequestHandler, Response } from 'express';
import { ENC_VERSION } from '../security/encryption.constants';
import { buildAad, encryptData } from '../security/encryption.service';

/**
 * Encrypts the JSON answer to a request that arrived encrypted (and only those). The whole body becomes exactly
 * { "res": "<base64 of IV + AUTH_TAG + ENCRYPTED_DATA>" }. The status code stays plain; X-Enc: 1 tells the client
 * to decrypt; Cache-Control: no-store. Errors raised after the session was proven are encrypted too.
 * Files, streams and any other non-JSON answer go out untouched (only res.json is wrapped).
 */
export function installResponseEncryption(req: Request, res: Response): void {
  const ctx = req.encryption;
  if (!ctx || (res as Response & { encryptionInstalled?: boolean }).encryptionInstalled) return;
  (res as Response & { encryptionInstalled?: boolean }).encryptionInstalled = true;

  const original = res.json.bind(res);
  res.json = (body?: unknown) => {
    if (res.getHeader('x-enc') === '1') return original(body); // never encrypt twice
    try {
      const blob = encryptData(
        body,
        ctx.keys.response,
        buildAad({
          version: ENC_VERSION, keyId: ctx.keyId, sessionId: ctx.sessionId, direction: 'res',
          method: ctx.method, path: ctx.path, requestId: ctx.requestId, merchantId: ctx.merchantId,
        }),
      );
      res.setHeader('X-Enc', '1');
      res.setHeader('Cache-Control', 'no-store');
      return original({ res: blob });
    } catch {
      res.status(500);
      return original({ error: { code: 'ENCRYPTION_FAILED', message: 'The response could not be encrypted' } });
    }
  };
}

/** Mounted after requestDecryption; requestDecryption installs it itself as soon as the session is proven, so errors it raises are encrypted too. */
export const responseEncryption: RequestHandler = (req, res, next) => {
  installResponseEncryption(req, res);
  next();
};
