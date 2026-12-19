import type { RequestHandler } from 'express';
import type { Role } from '../models/Membership';
import { forbidden, notFound } from '../lib/errors';

/** Run after tenant(): allows only the listed roles. */
export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!roles.includes(req.role)) throw forbidden(`Requires one of: ${roles.join(', ')}`);
    next();
  };

/**
 * PLATFORM_ADMIN: no membership needed; only for /api/platform/*. Everyone else (and a staff
 * read-only token) gets 404, so the staff routes can't be discovered.
 */
export const requirePlatformAdmin: RequestHandler = (req, _res, next) => {
  if (!req.user?.isPlatformAdmin || req.impersonation) throw notFound();
  next();
};
