import { formatInr } from '../lib/money';
import type { TenantDb } from '../lib/tenant';
import { ExecutionTask } from '../models';

export interface TaskStage {
  count: number;
  amount: number;
  amountFormatted: string;
}

export interface TaskStages {
  approved: TaskStage;
  avoided: TaskStage;
  realised: TaskStage;
}

const stage = (count: number, amount: number): TaskStage => ({ count, amount, amountFormatted: formatInr(amount) });

/**
 * The savings funnel as the execution tasks see it. Each stage is part of the one before:
 * approved = every task created, avoided = the change is made (waiting to verify, or verified),
 * realised = verified with proof. A failed task is approved but never avoided or realised.
 * null when the company has no tasks yet, so the older figures from the savings table stay in charge.
 */
export async function taskStages(db: TenantDb): Promise<TaskStages | null> {
  const [r] = await ExecutionTask.aggregate<{
    approved_n: number;
    approved_amt: number;
    avoided_n: number;
    avoided_amt: number;
    realised_n: number;
    realised_amt: number;
  }>([
    { $match: { merchantId: db.merchantId } },
    {
      $group: {
        _id: null,
        approved_n: { $sum: 1 },
        approved_amt: { $sum: '$amount' },
        avoided_n: { $sum: { $cond: [{ $in: ['$status', ['DONE', 'VERIFIED']] }, 1, 0] } },
        avoided_amt: { $sum: { $cond: [{ $in: ['$status', ['DONE', 'VERIFIED']] }, '$amount', 0] } },
        realised_n: { $sum: { $cond: [{ $eq: ['$status', 'VERIFIED'] }, 1, 0] } },
        realised_amt: { $sum: { $cond: [{ $eq: ['$status', 'VERIFIED'] }, { $ifNull: ['$realisedAmount', '$amount'] }, 0] } },
      },
    },
  ]);
  if (!r || r.approved_n === 0) return null;
  return {
    approved: stage(r.approved_n, r.approved_amt),
    avoided: stage(r.avoided_n, r.avoided_amt),
    realised: stage(r.realised_n, r.realised_amt),
  };
}
