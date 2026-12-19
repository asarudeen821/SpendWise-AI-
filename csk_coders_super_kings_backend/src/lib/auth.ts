import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { env } from '../config/env';
import { unauthorized } from './errors';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_COOKIE_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
export const IDLE_LIMIT_MS = 30 * 60 * 1000;

export const hashPassword = (plain: string) => bcrypt.hash(plain, 12);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

/** Access JWT: { sub: userId, sid: sessionId }, 15 minutes. */
export function signAccessToken(userId: string, sessionId: string): string {
  return jwt.sign({ sid: sessionId }, env.JWT_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  });
}

export function verifyAccessToken(token: string): { userId: string; sessionId: string } {
  try {
    const p = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (!p.sub || typeof p.sid !== 'string') throw new Error('bad claims');
    return { userId: p.sub, sessionId: p.sid };
  } catch {
    throw unauthorized('Invalid or expired token');
  }
}

export const IMPERSONATION_TTL_SECONDS = 30 * 60;

/**
 * Read-only staff token: { sub: staffId, merchantId, readOnly: true, typ: 'imp', jti }, 30 minutes.
 * It has no session (no `sid`), so verifyAccessToken() refuses it; only the auth middleware's
 * impersonation branch accepts it, for that one company and GET requests only.
 */
export function signImpersonationToken(staffId: string, merchantId: string, jti: string): string {
  return jwt.sign({ typ: 'imp', merchantId, readOnly: true }, env.JWT_SECRET, {
    algorithm: 'HS256',
    subject: staffId,
    jwtid: jti,
    expiresIn: IMPERSONATION_TTL_SECONDS,
  });
}

export type AccessClaims =
  | { kind: 'session'; userId: string; sessionId: string }
  | { kind: 'impersonation'; userId: string; merchantId: string; jti: string };

/** Verifies either kind of access token. */
export function verifyAnyAccessToken(token: string): AccessClaims {
  try {
    const p = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (!p.sub) throw new Error('bad claims');
    if (p.typ === 'imp') {
      if (p.readOnly !== true || typeof p.merchantId !== 'string' || typeof p.jti !== 'string') throw new Error('bad claims');
      return { kind: 'impersonation', userId: p.sub, merchantId: p.merchantId, jti: p.jti };
    }
    if (typeof p.sid !== 'string') throw new Error('bad claims');
    return { kind: 'session', userId: p.sub, sessionId: p.sid };
  } catch {
    throw unauthorized('Invalid or expired token');
  }
}

export const sha256 =(v: string) => crypto.createHash('sha256').update(v).digest('hex');

/** Opaque refresh token: 64 random bytes. Only its hash is stored. */
export function newRefreshToken() {
  const raw = crypto.randomBytes(64).toString('base64url');
  return { raw, hash: sha256(raw) };
}
