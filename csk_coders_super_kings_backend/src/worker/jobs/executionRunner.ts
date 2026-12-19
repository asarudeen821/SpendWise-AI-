import { backoffMs, capabilityByName, MAX_ATTEMPTS, plainError } from '../../lib/executionConnectors';
import { logger } from '../../lib/logger';
import { notify } from '../../lib/notify';
import { withTenant } from '../../lib/tenant';
import { ExecutionTask, Membership, Merchant, Recommendation } from '../../models';

/** At most this many tasks per company per run, so one busy company cannot hold the others up. */
const BATCH = 20;

/**
 * Runs the tasks that a vendor API makes (mode API, status TODO) through the connector capability map.
 * Success: the task is DONE and waits to be verified. A failure that may pass (a timeout) is tried again after
 * 5, 10 and 20 minutes; one that will not (Zoom's error 3412) or the last try fails the task, and the
 * people who can fix it are told. A task a person does (MANUAL) is never touched here.
 */
export async function runExecutionTasks(now = new Date(), only?: string[]) {
  const merchants = await Merchant.find({ paused: false, ...(only ? { _id: { $in: only } } : {}) }).select('slug');
  let done = 0;
  let failed = 0;
  for (const m of merchants) {
    try {
      const result = await withTenant(m.id, async (db) => {
        const tasks = await ExecutionTask.find(
          db.scope({ mode: 'API', status: 'TODO', $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }] }),
        )
          .sort({ number: 1 })
          .limit(BATCH);
        let ok = 0;
        let bad = 0;
        for (const t of tasks) {
          const capability = capabilityByName(t.connector);
          const outcome = capability ? await capability.run(t) : null;
          if (outcome?.ok) {
            await db.updateOne(
              ExecutionTask,
              { _id: t.id },
              { $set: { status: 'DONE', startedAt: t.startedAt ?? now, doneAt: now, attempts: t.attempts + 1, errorCode: null, errorMessage: null, nextAttemptAt: null } },
            );
            if (t.recommendationId) {
              await db.updateOne(Recommendation, { _id: t.recommendationId }, { $set: { savingsStage: 'AVOIDED' } });
            }
            ok++;
            continue;
          }
          const error = outcome && !outcome.ok
            ? outcome
            : { code: 'NO_CONNECTOR', message: 'No connection to this vendor is set up, so a person has to do it.', retryable: false };
          const attempts = t.attempts + 1;
          const giveUp = !error.retryable || attempts >= MAX_ATTEMPTS;
          await db.updateOne(
            ExecutionTask,
            { _id: t.id },
            {
              $set: giveUp
                ? { status: 'FAILED', attempts, errorCode: error.code, errorMessage: plainError(error.code, error.message), nextAttemptAt: null }
                : { attempts, errorCode: error.code, errorMessage: error.message, nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)) },
            },
          );
          if (giveUp) {
            bad++;
            const people = t.assigneeId
              ? [t.assigneeId]
              : (await Membership.find({ merchantId: m.id, role: { $in: ['OWNER', 'ADMIN'] } }).select('userId')).map((x) => x.userId);
            await notify(people, 'execution.failed', `Task EXE-${t.number} failed`, `${t.title}: ${plainError(error.code, error.message)}`, '/execution');
          }
        }
        return { ok, bad };
      });
      done += result.ok;
      failed += result.bad;
      if (result.ok || result.bad) logger.info({ merchant: m.slug, ...result }, 'execution tasks run');
    } catch (err) {
      logger.error({ merchant: m.slug, err: (err as Error).message }, 'execution run failed');
    }
  }
  return { companies: merchants.length, done, failed };
}
