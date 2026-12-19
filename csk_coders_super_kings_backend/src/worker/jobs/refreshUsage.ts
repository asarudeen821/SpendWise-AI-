import { Merchant } from '../../models';
import { withTenant } from '../../lib/tenant';
import { logger } from '../../lib/logger';
import { ingestUsage } from '../../services/usage/ingest.service';
import { refreshUsageViews } from '../../services/usage/refresh.service';
import { clearUsageCache } from '../../services/usage/usage.service';
import type { UsageSource } from '../../models/UsageEvent';

/** Where daily usage comes from once a connector (Microsoft 365, Google Workspace, Slack...) can report it. */
export interface UsageFeed {
  source: Extract<UsageSource, 'CONNECTOR'>;
  name: string;
  /** Who used which app on which day, since `since` (a YYYY-MM-DD day). */
  fetch(merchantId: string, since: string): Promise<{ email: string; app: string; day: string; actions?: number }[]>;
}
/** Empty until a connector can report usage; imports go through POST /api/usage/events. */
export const USAGE_FEEDS: UsageFeed[] = [];

/**
 * Nightly: pull yesterday's usage from every feed, then rebuild usage_daily for everyone.
 */
export async function refreshUsage(now = new Date()) {
  let pulled = 0;
  if (USAGE_FEEDS.length > 0) {
    const since = new Date(now.getTime() - 2 * 86_400_000).toISOString().slice(0, 10);
    const merchants = await Merchant.find({ paused: false }).select('_id');
    for (const m of merchants) {
      for (const feed of USAGE_FEEDS) {
        try {
          const rows = await feed.fetch(m.id, since);
          if (rows.length === 0) continue;
          const out = await withTenant(m.id, (db) => ingestUsage(db, rows, feed.source));
          pulled += out.stored;
        } catch (err) {
          logger.error({ merchantId: m.id, feed: feed.name, err: (err as Error).message }, 'usage feed failed');
        }
      }
    }
  }
  const { asOf, ms } = await refreshUsageViews();
  clearUsageCache();
  return { pulled, asOf, refreshMs: ms };
}
