import { logger } from '../../lib/logger';
import { withTenant, type TenantDb } from '../../lib/tenant';
import { Merchant } from '../../models';
import { runAlerts, sendDigests } from '../../services/reports/alerts';
import { detectAnomalies } from '../../services/reports/anomalies';
import { runDueReports } from '../../services/reports/scheduled';
import { writeSnapshots } from '../../services/reports/snapshots';

/**
 * Runs `fn` for every company that is not paused, so one company's failure never stops the others.
 */
async function eachCompany<T extends Record<string, number>>(name: string, fn: (db: TenantDb) => Promise<T>, only?: string[]) {
  const merchants = await Merchant.find({ paused: false, ...(only ? { _id: { $in: only } } : {}) }).select('slug');
  const total: Record<string, number> = { companies: 0, failed: 0 };
  for (const m of merchants) {
    try {
      const r = await withTenant(m.id, fn);
      total.companies++;
      for (const [k, v] of Object.entries(r)) if (typeof v === 'number') total[k] = (total[k] ?? 0) + v;
    } catch (err) {
      total.failed++;
      logger.error({ job: name, merchant: m.slug, err: (err as Error).message }, 'company failed');
    }
  }
  return total;
}

/** Nightly: save today's pilot numbers, so later reports have real history to compare with. */
export const snapshotMetrics = (now = new Date(), only?: string[]) =>
  eachCompany('snapshot-metrics', async (db) => ({ rows: (await writeSnapshots(db, now)).rows }), only);

/** Every 15 minutes: run the anomaly rules, then the alert rules (which tell people about what is new). */
export const anomaliesAndAlerts = (now = new Date(), only?: string[]) =>
  eachCompany('anomalies-alerts', async (db) => {
    const found = await detectAnomalies(db, now);
    const sent = await runAlerts(db, now);
    return { anomalies: found.found, newAnomalies: found.created.length, ...sent };
  }, only);

/** Every 5 minutes: send the scheduled reports whose time has come. */
export const scheduledReports = (now = new Date(), only?: string[]) =>
  eachCompany('scheduled-reports', (db) => runDueReports(db, now), only);

/** 9 am: one digest per person who reads alerts once a day. */
export const alertDigest = (now = new Date(), only?: string[]) => eachCompany('alert-digest', (db) => sendDigests(db, now), only);
