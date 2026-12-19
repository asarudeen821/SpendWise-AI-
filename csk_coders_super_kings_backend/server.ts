import type { Server } from 'node:http';
import app from './src/app';
import { env } from './src/config/env';
import { logger } from './src/lib/logger';
import { checkAiModels } from './src/lib/ai';
import { checkMailTransport } from './src/lib/mailer';
import { startNightlyJobs } from './src/jobs/recommendations.job';
import { failStaleJobsEverywhere } from './src/services/contracts/extract.service';
import { connectDb, disconnectDb, pingDb, syncAllIndexes } from './src/models';

let server: Server | undefined;
let stopJobs: (() => void) | undefined;
let stopping = false;

/** Finish the requests in progress, close the DB connection, then exit. Forced after 10 s. */
function shutdown(code: number, reason: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ reason }, 'Shutting down');
  setTimeout(() => process.exit(code || 1), 10_000).unref();
  stopJobs?.();
  const closed = server
    ? new Promise<void>((resolve) => server!.close(() => resolve()))
    : Promise.resolve();
  void closed
    .then(() => disconnectDb())
    .catch((err: Error) => logger.error({ err: err.message }, 'Error while shutting down'))
    .finally(() => process.exit(code));
}

process.on('SIGTERM', () => shutdown(0, 'SIGTERM'));
process.on('SIGINT', () => shutdown(0, 'SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason instanceof Error ? reason.message : String(reason) }, 'Unhandled promise rejection');
  shutdown(1, 'unhandledRejection');
});
process.on('uncaughtException', (err) => {
  logger.error({ err: err.message }, 'Uncaught exception');
  shutdown(1, 'uncaughtException');
});

(async () => {
  await connectDb();
  await pingDb();
  await syncAllIndexes();
  logger.info('MongoDB connected');

  if (env.COOKIE_SECURE === 'false') {
    const msg = 'COOKIE_SECURE=false: the refresh cookie is sent without the Secure flag. Local development only.';
    if (env.NODE_ENV === 'production') throw new Error(msg);
    logger.warn(msg);
  }

  if (!env.GEMINI_API_KEY && !env.GROQ_API_KEY) {
    logger.warn(
      'AI keys not set (GEMINI_API_KEY, GROQ_API_KEY): Ask SpendWise, vendor briefs, savings reasons and contract reading all use rules, not a model.',
    );
  }
  if (env.AI_CONTRACTS === 'off') logger.info('AI_CONTRACTS=off: contracts are read by pattern matching only.');
  void checkAiModels().then((checks) => {
    for (const c of checks) {
      const setting = c.provider === 'gemini' ? 'GEMINI_MODEL / GEMINI_API_KEY' : 'GROQ_MODEL / GROQ_API_KEY';
      if (c.ok === false) logger.error({ provider: c.provider, model: c.model }, `AI model check failed: ${c.detail}. Check ${setting} in .env; until then this provider is skipped on every call.`);
      else if (c.ok === null) logger.warn({ provider: c.provider, model: c.model }, `AI model check inconclusive: ${c.detail}`);
      else logger.info({ provider: c.provider, model: c.model }, 'AI model check passed');
    }
  });

  await checkMailTransport();

  await failStaleJobsEverywhere().catch((e: Error) => logger.warn({ err: e.message }, 'Could not check for stopped contract readings'));

  server = app.listen(env.PORT, '0.0.0.0', () => logger.info(`API listening on :${env.PORT}`));
  stopJobs = startNightlyJobs();
})().catch((err: Error & { errors?: Error[] }) => {
  logger.error({ err: err.message || err.errors?.map((e) => e.message).join('; ') }, 'Startup failed');
  process.exit(1);
});
