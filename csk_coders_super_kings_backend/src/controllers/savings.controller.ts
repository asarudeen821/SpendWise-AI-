import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { formatInr } from '../lib/money';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import { notify } from '../lib/notify';
import * as service from '../services/savings.service';

export const list = async (req: Request, res: Response) => {
  res.json(await service.listSavings(req.db, req.valid.query));
};

export const summary = async (req: Request, res: Response) => {
  res.json(await service.savingsSummary(req.db));
};

export const stages = async (req: Request, res: Response) => {
  res.json(await service.savingsStages(req.db));
};

export const get = async (req: Request, res: Response) => {
  res.json(service.serializeSaving(await service.getSaving(req.db, req.valid.params.id)));
};

const VERB = { APPROVED: 'approved', REJECTED: 'rejected', IMPLEMENTED: 'marked as implemented' } as const;

/** Every decision is audited and tells the people affected, in the same transaction as the change. */
const decision = (to: service.Decision) => async (req: Request, res: Response) => {
  const note: string | undefined = req.valid.body?.note;
  const { before, saving } = await service.decide(req.db, req.valid.params.id, to, req.user.id, note);

  await audit(req, `saving.${to === 'IMPLEMENTED' ? 'implement' : to === 'APPROVED' ? 'approve' : 'reject'}`, 'Saving', saving.id,
    `${req.user.email} ${VERB[to]} saving "${saving.title}" (${formatInr(saving.amount)})`,
    { from: before, to, amount: saving.amount, appId: saving.appId, note: note ?? null });

  invalidateDashboardOnChange(res, req.merchantId); // the dashboard's stages just changed

  const recipients = await service.decisionRecipients(req.db, saving, to, req.user.id);
  await notify(
    recipients,
    `saving.${to.toLowerCase()}`,
    `Saving ${VERB[to]}: ${saving.title}`,
    `${formatInr(saving.amount)} a year, ${VERB[to]} by ${req.user.email}${note ? `. Note: ${note}` : ''}`,
    `/savings/${saving.id}`,
  );
  res.json(service.serializeSaving(saving));
};

export const approve = decision('APPROVED');
export const reject = decision('REJECTED');
export const implement = decision('IMPLEMENTED');
