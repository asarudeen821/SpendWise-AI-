import type { Request } from 'express';
import { logger } from './logger';

/** Query handle for staff handlers: every cross-company read says why it runs, so access is traceable. */
export interface PlatformDb {
  log(purpose: string, merchantId?: string): void;
}

/**
 * Logs why a staff query runs (no values, ids only), so cross-company access is traceable.
 */
export function logPlatformQuery(req: Request, purpose: string, merchantId?: string) {
  logger.info({ staffId: req.user?.id, requestId: req.requestId, purpose, ...(merchantId ? { merchantId } : {}) }, 'platform query');
}

/** Runs fn with a traceable staff query handle for /api/platform handlers. */
export async function withPlatform<T>(req: Request, fn: (db: PlatformDb) => Promise<T>): Promise<T> {
  const db: PlatformDb = {
    log: (purpose: string, merchantId?: string) => logPlatformQuery(req, purpose, merchantId),
  };
  return fn(db);
}
