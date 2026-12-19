import { conflict, forbidden, notFound, unprocessable } from '../lib/errors';
import type { TenantDb } from '../lib/tenant';
import { Approval, ApprovalEvent, ExecutionTask, Recommendation } from '../models';
import type { Who } from './approvals.service';

/** How long after sending the sender can take it back. */
export const UNDO_MINUTES = 10;

/**
 * Takes back approvals just sent from another screen (People, Renewals): only the person who sent them,
 * within UNDO_MINUTES, and only while nobody has decided (steps passed automatically don't count).
 * `belongs` checks each idea came from the calling screen. Ideas made by the send are removed;
 * ideas that existed before go back to open.
 */
export async function takeBackApprovals(
  db: TenantDb,
  who: Who,
  approvalIds: string[],
  belongs: (rec: Recommendation) => boolean,
  notOurs = 'That approval was not sent from here',
) {
  const approvals = await db.find(Approval, { _id: { $in: approvalIds } });
  if (approvals.length !== approvalIds.length) throw notFound('Approval not found');
  const recIds = approvals.map((a) => a.recommendationId).filter((x): x is string => !!x);
  const recs = recIds.length ? await db.find(Recommendation, { _id: { $in: recIds } }) : [];
  const recOf = new Map(recs.map((r) => [r.id, r]));

  for (const a of approvals) {
    const rec = a.recommendationId ? recOf.get(a.recommendationId) : undefined;
    if (!rec || !belongs(rec)) throw unprocessable(notOurs, 'NOT_FROM_HERE');
    if (a.createdBy !== who.id) throw forbidden('Only the person who sent it can undo it');
    if (Date.now() - new Date(a.createdAt).getTime() > UNDO_MINUTES * 60_000) {
      throw conflict('It is too late to undo this; reject it in Approvals instead');
    }
  }
  const decided = await db.count(ApprovalEvent, {
    approvalId: { $in: approvalIds },
    actorUserId: { $ne: null },
  });
  if (decided > 0) throw conflict('Someone has already decided on this; it can no longer be undone');

  await db.deleteMany(ExecutionTask, { approvalId: { $in: approvalIds } });
  await db.deleteMany(ApprovalEvent, { approvalId: { $in: approvalIds } });
  await db.deleteMany(Approval, { _id: { $in: approvalIds } });

  let removed = 0;
  let reopened = 0;
  for (const a of approvals) {
    const rec = recOf.get(a.recommendationId!)!;
    // Made by this send (created within a minute of the approval): remove it; otherwise reopen it
    const madeBySend = Math.abs(new Date(rec.createdAt).getTime() - new Date(a.createdAt).getTime()) < 60_000;
    if (madeBySend) {
      await db.deleteOne(Recommendation, { _id: rec.id });
      removed += 1;
    } else {
      await db.updateOne(Recommendation, { _id: rec.id }, { $set: { status: 'OPEN' } });
      reopened += 1;
    }
  }
  return { undone: approvals.length, removed, reopened };
}
