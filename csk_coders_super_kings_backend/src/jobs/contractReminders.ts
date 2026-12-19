import { withJobLock } from '../lib/jobLock';
import { logger } from '../lib/logger';
import { withTenant } from '../lib/tenant';
import { connectDb, disconnectDb, Merchant } from '../models';
import { sendDueReminders } from '../services/contracts.service';

/**
 * Daily: tell each company about contracts whose last day to change is 30, 7 or 1 day away.
 * Reminders are scheduled (and re-scheduled when dates change) by the contracts service; this
 * only sends the ones that are due. Run it from a scheduler: `npm run job:contract-reminders`.
 */
export async function runContractReminders() {
  const companies = await Merchant.find({ paused: false }).select('_id');
  let sent = 0;
  for (const company of companies) {
    try {
      const result = await withTenant(company.id, (db) => sendDueReminders(db));
      sent += result.sent;
    } catch (err) {
      // One company's failure must not stop the others.
      logger.error({ merchantId: company.id, err: (err as Error).message }, 'contract reminders failed');
    }
  }
  return { companies: companies.length, sent };
}

if (require.main === module) {
  connectDb()
    .then(() => withJobLock('contract-reminders', () => runContractReminders()))
    .then((r) => logger.info(r.ran ? r.result : { skipped: 'another run holds the lock' }, 'contract reminders sent'))
    .catch((err: Error) => {
      logger.error({ err: err.message }, 'contract reminders job failed');
      process.exitCode = 1;
    })
    .finally(() => disconnectDb());
}
