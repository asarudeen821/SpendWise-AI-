import { logger } from '../../lib/logger';
import { withTenant } from '../../lib/tenant';
import { DiscoveryEvent, Merchant } from '../../models';
import { discover, ingest } from '../../services/applications/discovery.service';
import { linkSubscriptions } from '../../services/applications/link';

/**
 * Sign-in sources a connector can read (Google Workspace / Microsoft 365 sign-in logs).
 * The demo connectors hold demo tokens, so none is registered; their events arrive through
 * POST /api/applications/discoveries instead and are matched here like any other.
 */
export interface SignInSource {
  provider: 'google' | 'microsoft';
  /** Sign-ins since `since`, as discovery events (app name, person's email, time, a stable ref). */
  fetch(merchantId: string, since: Date): Promise<{ name: string; email: string; occurredAt: Date; ref: string }[]>;
}
export const SIGN_IN_SOURCES: SignInSource[] = [];

/**
 * Match new sign-ins and card / expense lines to apps, for every active company.
 */
export async function discoverApps(now = new Date()) {
  const merchants = await Merchant.find({ paused: false }).select('slug');
  let found = 0;
  for (const m of merchants) {
    try {
      const result = await withTenant(m.id, async (db) => {
        for (const source of SIGN_IN_SOURCES) {
          const rows = await source.fetch(m.id, new Date(now.getTime() - 2 * 3600 * 1000));
          if (rows.length) {
            await ingest(db, rows.map((r) => ({ source: 'SSO' as const, provider: source.provider, ...r })));
          }
        }
        await linkSubscriptions(db, now);
        const unmatched = await db.count(DiscoveryEvent, { matchedAt: null });
        return unmatched > 0 ? discover(db, now) : null;
      });
      if (result?.newApps.length) {
        found += result.newApps.length;
        logger.info({ merchant: m.slug, newApps: result.newApps.length, matched: result.matched }, 'apps discovered');
      }
    } catch (err) {
      logger.error({ merchant: m.slug, err: (err as Error).message }, 'app discovery failed');
    }
  }
  return { companies: merchants.length, newApps: found };
}
