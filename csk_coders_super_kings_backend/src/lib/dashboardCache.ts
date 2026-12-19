import type { Response } from 'express';

/**
 * Dashboard summary cache, one entry per company, kept for 5 minutes.
 * In memory, so it is per server process; with several processes each has its own copy
 * and a change shows on the others within the 5 minutes.
 *
 * Every entry remembers the version it was computed under. Invalidating bumps the version,
 * so a summary that was being computed while a change landed is never stored as fresh.
 */
export const DASHBOARD_TTL_MS = 5 * 60 * 1000;

interface Entry {
  value: unknown;
  expires: number;
  version: number;
}
const entries = new Map<string, Entry>();
const versions = new Map<string, number>();
const versionOf = (merchantId: string) => versions.get(merchantId) ?? 0;

export async function cachedDashboard<T>(merchantId: string, compute: () => Promise<T>): Promise<T> {
  const hit = entries.get(merchantId);
  if (hit && hit.expires > Date.now() && hit.version === versionOf(merchantId)) return hit.value as T;
  const version = versionOf(merchantId);
  const value = await compute();
  entries.set(merchantId, { value, expires: Date.now() + DASHBOARD_TTL_MS, version });
  return value;
}

export function invalidateDashboard(merchantId: string) {
  versions.set(merchantId, versionOf(merchantId) + 1);
  entries.delete(merchantId);
}

/**
 * For handlers that change what the dashboard shows (approval, execution, import).
 * The request's changes only become visible when its transaction commits, just before the
 * response ends, so invalidate now and again once the response has finished.
 */
export function invalidateDashboardOnChange(res: Response, merchantId: string) {
  invalidateDashboard(merchantId);
  res.once('finish', () => invalidateDashboard(merchantId));
}

/** Tests only. */
export function clearDashboardCache() {
  entries.clear();
  versions.clear();
}
