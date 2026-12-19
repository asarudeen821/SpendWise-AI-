import type { Request, RequestHandler } from 'express';
import { IDLE_LIMIT_MS, verifyAnyAccessToken } from '../lib/auth';
import { forbidden, unauthorized } from '../lib/errors';
import { PlatformImpersonation, Session, User } from '../models';

/** Activity is written at most this often, so a busy page does not write on every request. */
const TOUCH_EVERY_MS = 60 * 1000;
const READ_METHODS = new Set(['GET', 'HEAD']);

async function impersonation(req: Request, claims: { userId: string; merchantId: string; jti: string }) {
  const row = await PlatformImpersonation.findById(claims.jti).lean();
  const user = row ? await User.findById(claims.userId) : null;
  const valid =
    row &&
    user &&
    user.isActive &&
    user.isPlatformAdmin &&
    row.staffId === claims.userId &&
    row.merchantId === claims.merchantId &&
    new Date(row.expiresAt).getTime() > Date.now();
  if (!valid || !user) throw unauthorized('The read-only view has ended');
  if (!READ_METHODS.has(req.method)) throw forbidden('Staff read-only view: changes are not allowed', 'READ_ONLY');

  req.user = { id: user.id, email: user.email, isPlatformAdmin: true, sessionId: '' };
  req.impersonation = { merchantId: claims.merchantId, jti: claims.jti };
}

export const auth: RequestHandler = async (req, _res, next) => {
  const header = req.header('authorization') ?? '';
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) throw unauthorized();

  const claims = verifyAnyAccessToken(token);
  if (claims.kind === 'impersonation') {
    await impersonation(req, claims);
    return next();
  }

  const { userId, sessionId } = claims;
  const session = await Session.findOne({ _id: sessionId, userId, revokedAt: null });
  const user = session ? await User.findById(session.userId) : null;
  if (!session || !user || !user.isActive) throw unauthorized('Session ended, please sign in again');

  // 30 minutes without a request ends the session, even if the access token itself is still valid
  const idleMs = Date.now() - session.lastSeenAt.getTime();
  if (idleMs > IDLE_LIMIT_MS) {
    await Session.updateOne({ _id: session.id, revokedAt: null }, { $set: { revokedAt: new Date() } });
    throw unauthorized('Session expired, please sign in again');
  }
  if (idleMs > TOUCH_EVERY_MS) {
    await Session.updateOne({ _id: session.id, revokedAt: null }, { $set: { lastSeenAt: new Date() } });
  }

  req.user = { id: user.id, email: user.email, isPlatformAdmin: user.isPlatformAdmin, sessionId: session.id };
  next();
};
