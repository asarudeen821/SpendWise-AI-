import crypto from 'crypto';
import { JobLock } from '../models';
import { logger } from './logger';

const LOCK_TTL_MS = 30 * 60 * 1000;

/**
 * Runs `fn` only if no other process (a second pm2 app, a manual run of the same job, another server) is running
 * the same job right now. Uses an atomic MongoDB lock document in `job_locks` with a safety expiry TTL.
 * Returns { ran: false } when another run holds an active lock.
 */
export async function withJobLock<T>(name: string, fn: () => Promise<T>): Promise<{ ran: true; result: T } | { ran: false }> {
  const key = `spendwise:job:${name}`;
  const owner = crypto.randomUUID();
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + LOCK_TTL_MS);

  let acquired = false;
  try {
    const doc = await JobLock.findOneAndUpdate(
      { _id: key, lockedUntil: { $lte: now } },
      { $set: { owner, lockedAt: now, lockedUntil } },
      { upsert: true, returnDocument: 'after' },
    );
    acquired = doc?.owner === owner;
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000) {
      logger.info({ job: name }, 'job skipped: another run holds the lock');
      return { ran: false };
    }
    throw err;
  }

  if (!acquired) {
    logger.info({ job: name }, 'job skipped: another run holds the lock');
    return { ran: false };
  }

  try {
    return { ran: true, result: await fn() };
  } finally {
    await JobLock.deleteOne({ _id: key, owner }).catch(() => undefined);
  }
}
