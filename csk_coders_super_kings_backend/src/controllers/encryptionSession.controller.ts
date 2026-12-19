import type { Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { AppError, forbidden, notFound, validation } from '../lib/errors';
import { createEncryptionSession, findLiveEncryptionSession, revokeEncryptionSession } from '../lib/encryptionSessions';
import { Membership } from '../models';
import { ENC_ALGORITHM, ENC_VERSION, EXCLUDED_PREFIXES, MAX_DATA_CHARS } from '../security/encryption.constants';
import { buildAad, decryptData, encryptData, validateEncryptedPayload } from '../security/encryption.service';
import { requiredPrefixes, utilityApiEnabled } from '../security/encryption.policy';
import {
  activeKeyId,
  deriveSessionKeys,
  forgetSession,
  isEncryptionConfigured,
  isValidClientPublicKey,
  publicKeys,
} from '../security/key-management.service';

export const handshakeBody = z.strictObject({
  /** Base64 of the 65-byte uncompressed P-256 public key made by the browser for this session. */
  clientPublicKey: z.string().regex(/^[A-Za-z0-9+/]{87}=$/, 'A base64 P-256 public key is required'),
  /** Optional: pin the session to one company (the caller must be a member). */
  merchantId: z.uuid().optional(),
});
export const sessionParams = z.strictObject({ id: z.uuid() });
export const encryptBody = z.strictObject({ sessionId: z.uuid(), data: z.unknown() });
export const decryptBody = z.strictObject({ sessionId: z.uuid(), req: z.string().max(MAX_DATA_CHARS) });

const unavailable = () => new AppError(503, 'ENCRYPTION_UNAVAILABLE', 'Encryption is not available');

/** GET /api/security/keys: public. What a client needs to decide whether, and how, to encrypt. */
export function getKeys(_req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    enabled: env.ENC_POLICY !== 'DISABLED' && isEncryptionConfigured(),
    policy: env.ENC_POLICY,
    version: ENC_VERSION,
    algorithm: ENC_ALGORITHM,
    activeKeyId: isEncryptionConfigured() ? activeKeyId() : null,
    keys: isEncryptionConfigured() ? publicKeys() : [],
    excludedPrefixes: EXCLUDED_PREFIXES,
    requiredPrefixes: requiredPrefixes(),
    sessionTtlSeconds: env.ENC_SESSION_TTL_SECONDS,
    maxSkewSeconds: env.ENC_MAX_SKEW_SECONDS,
    serverTime: Date.now(),
  });
}

/**
 * POST /api/security/session. The browser sends its public key; both sides then derive the same keys.
 * Signed in (Bearer token): a session for that user. No token: an anonymous, short-lived session for sign-in / sign-up.
 */
export async function createSession(req: Request, res: Response) {
  if (env.ENC_POLICY === 'DISABLED' || !isEncryptionConfigured()) throw unavailable();
  const { clientPublicKey, merchantId } = req.valid.body as z.infer<typeof handshakeBody>;
  if (!isValidClientPublicKey(Buffer.from(clientPublicKey, 'base64'))) {
    throw validation({ clientPublicKey: 'Not a valid P-256 public key' });
  }
  const userId: string | null = req.user?.id ?? null; // set by `auth` only when a token was sent
  if (merchantId && !userId) throw validation({ merchantId: 'Sign in to pin a session to a company' });
  if (merchantId && userId && !(await Membership.findOne({ userId, merchantId }).select('_id'))) {
    throw forbidden('You are not a member of this company');
  }

  const keyId = activeKeyId();
  const session = await createEncryptionSession({ userId, merchantId: merchantId ?? null, keyId, clientPublicKey });
  const pub = publicKeys().find((k) => k.keyId === keyId)!;
  res.status(201).json({
    sessionId: session.id,
    keyId,
    serverPublicKey: pub.publicKey,
    algorithm: ENC_ALGORITHM,
    version: ENC_VERSION,
    expiresAt: session.expiresAt.toISOString(),
    serverTime: Date.now(),
  });
}

/** DELETE /api/security/session/:id: ends one of the caller's sessions. */
export async function deleteSession(req: Request, res: Response) {
  const { id } = req.valid.params as z.infer<typeof sessionParams>;
  forgetSession(id);
  if (!(await revokeEncryptionSession(id, req.user.id))) throw notFound('Session not found');
  res.status(204).end();
}

const utilityAad = (keyId: string, sessionId: string) =>
  buildAad({ version: ENC_VERSION, keyId, sessionId, direction: 'util', method: '', path: '', requestId: '', merchantId: '' });

async function utilityKeys(userId: string, sessionId: string) {
  if (!utilityApiEnabled()) throw notFound('Route not found'); // looks like it does not exist
  const session = await findLiveEncryptionSession(sessionId, userId);
  // Same answer for "not yours", "expired" and "revoked": nothing to learn about other people's sessions
  if (!session) throw new AppError(401, 'ENC_SESSION_EXPIRED', 'The encryption session has ended');
  return { session, keys: deriveSessionKeys(session.keyId, Buffer.from(session.clientPublicKey, 'base64'), session.id) };
}

/** POST /api/security/encrypt: { sessionId, data } -> { res: "<base64>" }, under the caller's own session. */
export async function encryptValue(req: Request, res: Response) {
  const { sessionId, data } = req.valid.body as z.infer<typeof encryptBody>;
  if (JSON.stringify(data ?? null).length > MAX_DATA_CHARS / 40) throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Value is too large');
  const { session, keys } = await utilityKeys(req.user.id, sessionId);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ res: encryptData(data, keys.utility, utilityAad(session.keyId, session.id)) });
}

/** POST /api/security/decrypt: { sessionId, req: "<base64>" } -> { data }. Only strings made under the caller's own session open. */
export async function decryptValue(req: Request, res: Response) {
  const { sessionId, req: blob } = req.valid.body as z.infer<typeof decryptBody>;
  if (!validateEncryptedPayload(blob)) throw new AppError(400, 'ENCRYPTION_FAILED', 'The value could not be decrypted');
  const { session, keys } = await utilityKeys(req.user.id, sessionId);
  try {
    const data = decryptData(blob, keys.utility, utilityAad(session.keyId, session.id));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ data });
  } catch {
    throw new AppError(400, 'ENCRYPTION_FAILED', 'The value could not be decrypted');
  }
}
