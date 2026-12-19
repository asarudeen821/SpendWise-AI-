import type { Request, Response } from 'express';
import { refOf, type Outcome } from '../services/approvals.service';
import { audit } from './audit';
import { invalidateDashboardOnChange } from './dashboardCache';
import { formatInr } from './money';
import { notify } from './notify';

/**
 * After an approval is created or decided: audit it, tell the next person and refresh the dashboard,
 * all in the request's transaction. Used by /api/approvals and the People screen.
 */
export async function announceApproval(req: Request, res: Response, action: string, outcome: Outcome) {
  const { approval, recipients, summary, meta } = outcome;
  await audit(req, `approval.${action}`, 'Approval', approval.id, `${req.user.email}: ${summary}`, { ref: refOf(approval), ...meta });
  await notify(
    recipients,
    `approval.${action}`,
    `${refOf(approval)}: ${approval.title}`,
    `${summary} (${formatInr(approval.amount)} a year)`,
    `/approvals?id=${approval.id}`,
  );
  invalidateDashboardOnChange(res, req.merchantId); // approvals waiting on someone just changed
}
