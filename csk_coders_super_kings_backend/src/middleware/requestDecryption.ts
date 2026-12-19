import querystring from 'querystring';
import type { RequestHandler } from 'express';
import { AppError } from '../lib/errors';
import { claimRequestId, findLiveSessionById } from '../lib/encryptionSessions';
import { verifyAnyAccessToken } from '../lib/auth';
import { ENC_VERSION, HEADER_REQ, HEADER_SESSION } from '../security/encryption.constants';
import { buildAad, decryptData, validateEncryptedPayload } from '../security/encryption.service';
import { isExcluded, policyFor, requestPath } from '../security/encryption.policy';
import { deriveSessionKeys, hasKey } from '../security/key-management.service';
import type { RequestPlain } from '../security/encryption.types';
import { env } from '../config/env';
import { installResponseEncryption } from './responseEncryption';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_ID = /^[\w.-]{8,64}$/;

// Before a session is trusted these answers are minimal plain JSON (the error handler's usual shape, no details).
const failed = () => new AppError(400, 'ENCRYPTION_FAILED', 'The request could not be decrypted');
const ended = () => new AppError(401, 'ENC_SESSION_EXPIRED', 'The encryption session has ended');
const bearerOf = (header: string | undefined) => {
  const [scheme, token] = (header ?? '').split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
};

/**
 * An encrypted request is { "req": "<base64>" } (GET / DELETE: the same string in the X-Enc-Req header), with the
 * session id in X-Enc-Session. The base64 holds IV(12) + AUTH_TAG(16) + ENCRYPTED_DATA, and the encrypted data is
 * { rid, ts, body?, query? }: the request id and timestamp are inside it, so the tag authenticates them.
 *
 * Checks, in order: the string, the session (live; anonymous or this user's, and a user's session also needs that
 * user's valid JWT), the AES-GCM tag over route / company / session, then (answers from here on are encrypted)
 * the time window and replay (the request id is claimed with one atomic INSERT).
 * The decrypted body and query replace req.body / req.query, so controllers and validators are unchanged.
 * Anonymous sessions (made before sign-in) serve sign-in, sign-up and password reset; they ignore any token.
 * With ENC_POLICY=DISABLED an unmarked request passes straight through (nothing changes).
 */
export const requestDecryption: RequestHandler = async (req, res, next) => {
  const path = requestPath(req);
  if (isExcluded(path)) return next();

  const policy = policyFor(path);
  const sessionId = req.header(HEADER_SESSION);

  if (!sessionId) {
    const isMultipart = (req.header('content-type') ?? '').toLowerCase().startsWith('multipart/');
    // Multipart uploads carry files, which cannot go in the JSON string; they are the one thing left plain
    if (policy === 'REQUIRED' && !isMultipart) throw new AppError(428, 'ENCRYPTION_REQUIRED', 'This request must be encrypted');
    return next();
  }
  if (policy === 'DISABLED') throw new AppError(400, 'ENCRYPTION_DISABLED', 'Encryption is not enabled');
  if (!UUID.test(sessionId)) throw failed();

  // The string: from the body ({ req } and nothing else) or, for GET / DELETE, from the header
  const fromHeader = req.header(HEADER_REQ);
  let blob: unknown = fromHeader;
  if (blob === undefined) {
    const b = req.body as Record<string, unknown> | undefined;
    blob = b && typeof b === 'object' && !Array.isArray(b) && Object.keys(b).length === 1 ? b.req : undefined;
  }
  if (!validateEncryptedPayload(blob)) throw failed();

  const session = await findLiveSessionById(sessionId);
  if (!session || !hasKey(session.keyId)) throw ended();
  if (session.userId) {
    // A user's session: the request must carry that same user's valid token (`auth` checks the live login later)
    const token = bearerOf(req.header('authorization'));
    if (!token) throw ended();
    const { userId } = verifyAnyAccessToken(token); // 401 when invalid or expired: the client refreshes its token
    if (userId !== session.userId) throw ended();
  }
  const merchantId = req.header('x-merchant-id') ?? '';
  if (session.merchantId && session.merchantId !== merchantId) throw new AppError(403, 'FORBIDDEN', 'You do not have access to this');

  const keys = deriveSessionKeys(session.keyId, Buffer.from(session.clientPublicKey, 'base64'), session.id);
  let plain: RequestPlain;
  try {
    plain = decryptData(
      blob,
      keys.request,
      buildAad({ version: ENC_VERSION, keyId: session.keyId, sessionId: session.id, direction: 'req', method: req.method, path, requestId: '', merchantId }),
    ) as RequestPlain;
    if (typeof plain !== 'object' || plain === null || typeof plain.rid !== 'string' || !REQUEST_ID.test(plain.rid) || !Number.isSafeInteger(plain.ts)) {
      throw failed();
    }
  } catch {
    throw failed();
  }

  // From here the session is proven (the tag verified), so answers, errors included, are encrypted
  req.encryption = { sessionId: session.id, keyId: session.keyId, requestId: plain.rid, keys, method: req.method, path, merchantId };
  installResponseEncryption(req, res);

  if (Math.abs(Date.now() - plain.ts) > env.ENC_MAX_SKEW_SECONDS * 1000) {
    // `fields` is the one extra value the error handler passes on: the client uses it to correct its clock
    throw new AppError(400, 'ENC_CLOCK_SKEW', 'The request is outside the allowed time window', { serverTime: String(Date.now()) });
  }
  // Only a request that proved it holds the key may use up a request id (so strangers cannot fill the table)
  if (!(await claimRequestId(session.id, plain.rid, env.ENC_MAX_SKEW_SECONDS * 2 + 60))) {
    throw new AppError(409, 'REPLAYED_REQUEST', 'This request was already processed');
  }

  req.body = plain.body === undefined ? {} : plain.body;
  if (typeof plain.query === 'string') {
    const query = querystring.parse(plain.query); // same parser Express 5 uses by default
    Object.defineProperty(req, 'query', { value: query, configurable: true, enumerable: true, writable: true });
  }
  next();
};
