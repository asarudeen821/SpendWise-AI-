import type { TenantDb } from '../lib/tenant';
import {
  App,
  Application,
  Approval,
  Contract,
  Employee,
  ExecutionTask,
  Integration,
  Saving,
  Vendor,
} from '../models';

export interface NavCounts {
  subscriptions: number;
  applications: number;
  vendors: number;
  contracts: number;
  licences: number;
  people: number;
  recommendations: number;
  approvals: number;
  execution: number;
  renewals: number;
  integrationIssues: number;
}

export async function navCounts(db: TenantDb, user: { id: string; name: string }, role: string): Promise<NavCounts> {
  const today = new Date().toISOString().slice(0, 10);
  const plus30 = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

  const [
    subscriptions,
    applications,
    vendors,
    contracts,
    licencesAgg,
    people,
    recommendations,
    approvals,
    hasExecTasks,
    openExecTasks,
    approvedSavings,
    appRenewals,
    contractRenewals,
    integrationIssues,
  ] = await Promise.all([
    db.count(App, { status: { $ne: 'RETIRED' } }),
    db.count(Application, { status: { $ne: 'BLOCKED' } }),
    db.count(Vendor),
    db.count(Contract),
    App.aggregate<{ total: number }>([
      { $match: { merchantId: db.merchantId, status: { $ne: 'RETIRED' } } },
      { $group: { _id: null, total: { $sum: '$seatsPurchased' } } },
    ]),
    db.count(Employee),
    db.count(Saving, { status: 'OPEN' }),
    db.count(Approval, {
      status: 'IN_APPROVAL',
      $or: [
        { currentStepRole: role as never },
        { currentStepName: new RegExp(`^${user.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      ],
    }),
    db.count(ExecutionTask),
    db.count(ExecutionTask, { status: { $ne: 'VERIFIED' } }),
    db.count(Saving, { status: 'APPROVED' }),
    db.count(App, { status: { $ne: 'RETIRED' }, renewalDate: { $gte: today, $lte: plus30 } }),
    db.count(Contract, { appId: null, endDate: { $gte: today, $lte: plus30 } }),
    db.count(Integration, { status: 'NEEDS_ATTENTION' }),
  ]);

  return {
    subscriptions,
    applications,
    vendors,
    contracts,
    licences: Number(licencesAgg[0]?.total ?? 0),
    people,
    recommendations,
    approvals,
    execution: hasExecTasks > 0 ? openExecTasks : approvedSavings,
    renewals: appRenewals + contractRenewals,
    integrationIssues,
  };
}
