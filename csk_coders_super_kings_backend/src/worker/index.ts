import 'dotenv/config';
import cron from 'node-cron';
import { withJobLock } from '../lib/jobLock';
import { logger } from '../lib/logger';
import { connectDb, disconnectDb } from '../models';
import { syncAllCompanies } from '../services/integrations.service';
import { discoverApps } from './jobs/discoverApps';
import { refreshUsage } from './jobs/refreshUsage';
import { renewalReminders } from './jobs/renewalReminders';
import { runContractReminders } from '../jobs/contractReminders';
import { purgeNotifications } from './jobs/purgeNotifications';
import { runExecutionTasks } from './jobs/executionRunner';
import { purgeExtractJobs } from './jobs/purgeExtractJobs';
import { purgeSessions } from './jobs/purgeSessions';
import { purgeEncryption } from '../lib/encryptionSessions';
import { alertDigest, anomaliesAndAlerts, scheduledReports, snapshotMetrics } from './jobs/reports';

/**
 * Background jobs: `npm run worker` (a separate process from the API).
 * `npm run worker -- --once` runs every job once and exits (handy after a big import).
 */
const jobs = [
  { name: 'discoverApps', schedule: '5 * * * *', run: () => discoverApps() },
  { name: 'refreshUsage', schedule: '15 1 * * *', run: () => refreshUsage() },
  { name: 'renewalReminders', schedule: '0 8 * * *', run: () => renewalReminders() },
  { name: 'contractReminders', schedule: '5 8 * * *', run: () => runContractReminders() },
  { name: 'syncIntegrations', schedule: '0 */6 * * *', run: () => syncAllCompanies() },
  { name: 'execution-runner', schedule: '*/5 * * * *', run: () => runExecutionTasks() },
  { name: 'snapshot-metrics', schedule: '30 1 * * *', run: () => snapshotMetrics() },
  { name: 'anomalies-alerts', schedule: '*/15 * * * *', run: () => anomaliesAndAlerts() },
  { name: 'scheduled-reports', schedule: '*/5 * * * *', run: () => scheduledReports() },
  { name: 'alert-digest', schedule: '0 9 * * *', run: () => alertDigest() },
  { name: 'purgeNotifications', schedule: '0 3 * * *', run: () => purgeNotifications() },
  { name: 'purge-extract-jobs', schedule: '30 3 * * *', run: () => purgeExtractJobs() },
  { name: 'purgeSessions', schedule: '30 3 * * *', run: () => purgeSessions() },
  { name: 'purgeEncryption', schedule: '45 3 * * *', run: () => purgeEncryption() },
];

async function runOnce(job: (typeof jobs)[number]) {
  const started = Date.now();
  try {
    // One run of a job at a time across every process: a second worker or a manual run skips instead of doubling e-mails
    const out = await withJobLock<object>(job.name, () => job.run());
    if (out.ran) logger.info({ job: job.name, ms: Date.now() - started, ...out.result }, 'job finished');
  } catch (err) {
    logger.error({ job: job.name, err: (err as Error).message }, 'job failed');
  }
}

async function main() {
  await connectDb();
  if (process.argv.includes('--once')) {
    for (const job of jobs) await runOnce(job);
    await disconnectDb();
    return;
  }
  for (const job of jobs) {
    // noOverlap: a slow run is never started twice
    cron.schedule(job.schedule, () => runOnce(job), { name: job.name, noOverlap: true, timezone: 'Asia/Kolkata' });
    logger.info({ job: job.name, schedule: job.schedule }, 'job scheduled');
  }
  const stop = async () => {
    await disconnectDb();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  logger.error({ err: (err as Error).message }, 'worker failed to start');
  process.exitCode = 1;
});
