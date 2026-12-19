import { IDLE_LIMIT_MS } from '../../lib/auth';
import { Session } from '../../models';

export const SESSION_KEEP_DAYS = 30;

/**
 * Nightly at 03:30: deletes sessions that were revoked, or that expired (30 minutes idle, never used again),
 * more than 30 days ago. Live sessions are never touched. Sessions are user-level docs (no company), so one query covers everyone.
 */
export async function purgeSessions(now = new Date()) {
  const cutoff = new Date(now.getTime() - SESSION_KEEP_DAYS * 86_400_000);
  const res = await Session.deleteMany({
    $or: [
      { revokedAt: { $lt: cutoff } },
      // Never revoked, but idle for longer than the idle limit before the cutoff: it expired then
      { revokedAt: null, lastSeenAt: { $lt: new Date(cutoff.getTime() - IDLE_LIMIT_MS) } },
    ],
  });
  return { deleted: Number(res.deletedCount ?? 0) };
}
