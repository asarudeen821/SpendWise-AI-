import { withJobLock } from '../lib/jobLock';
import { logger } from '../lib/logger';
import { withTenant } from '../lib/tenant';
import { Merchant } from '../models';
import { runEngine } from '../services/recommendationEngine';

/** Runs the rule engine for every company that is not paused, one after the other. One failing company does not stop the rest. */
export async function runForAllCompanies(opts: { rewrite?: boolean } = {}) {
  const companies = await Merchant.find({ paused: false }).select('_id');
  let failed = 0;
  for (const { id } of companies) {
    try {
      await withTenant(id, (db) => runEngine(db, { rewrite: opts.rewrite ?? true }));
    } catch (err) {
      failed++;
      logger.error({ merchantId: id, err: (err as Error).message }, 'recommendation engine failed for a company');
    }
  }
  logger.info({ companies: companies.length, failed }, 'nightly recommendation run finished');
  return { companies: companies.length, failed };
}

const HOUR_OF_RUN = 2; // 2 a.m. server time
const DAY = 24 * 3600 * 1000;

/** Milliseconds from `now` until the next 2 a.m. */
export function msUntilNextRun(now = new Date()): number {
  const next = new Date(now);
  next.setHours(HOUR_OF_RUN, 0, 0, 0);
  if (next.getTime() <= now.getTime()) next.setTime(next.getTime() + DAY);
  return next.getTime() - now.getTime();
}

/** The nightly run, skipped when another process is already doing it. */
const locked = () =>
  withJobLock('nightly-recommendations', () => runForAllCompanies()).catch((err: Error) =>
    logger.error({ err: err.message }, 'nightly recommendation run failed'),
  );

/** Starts the nightly run. The timers do not keep the process alive. */
export function startNightlyJobs(): () => void {
  let interval: NodeJS.Timeout | undefined;
  const first = setTimeout(() => {
    void locked();
    interval = setInterval(() => void locked(), DAY);
    interval.unref();
  }, msUntilNextRun());
  first.unref();
  return () => {
    clearTimeout(first);
    if (interval) clearInterval(interval);
  };
}
