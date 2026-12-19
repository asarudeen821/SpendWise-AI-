import { logger } from '../../lib/logger';
import { withTenant } from '../../lib/tenant';
import { Merchant } from '../../models';
import { purgeOlderThan } from '../../services/notifications.service';

export const NOTIFICATION_KEEP_DAYS = 180;

/** Nightly at 03:00: deletes notifications older than 180 days, for every company. One company failing does not stop the rest. */
export async function purgeNotifications(now = new Date()) {
  let deleted = 0;
  const merchants = await Merchant.find({}).select('_id');
  for (const m of merchants) {
    try {
      deleted += await withTenant(m.id, (db) => purgeOlderThan(db, NOTIFICATION_KEEP_DAYS, now));
    } catch (err) {
      logger.error({ merchantId: m.id, err: (err as Error).message }, 'notification purge failed');
    }
  }
  return { deleted };
}
