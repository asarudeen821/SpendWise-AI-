import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import { formatInr } from '../lib/money';
import { notify } from '../lib/notify';
import * as service from '../services/licences.service';

export const pool = async (req: Request, res: Response) => {
  res.json(await service.licencePool(req.db, req.valid.query));
};

export const reassign = async (req: Request, res: Response) => {
  const { subscriptionId } = req.valid.params;
  const out = await service.reassignSeats(req.db, subscriptionId, req.valid.body.count);
  const seats = `${out.given} ${out.given === 1 ? 'seat' : 'seats'}`;

  await audit(req, 'licence.reassign', 'App', subscriptionId,
    `${req.user.email} gave ${seats} of ${out.app.name} to people waiting`,
    { given: out.given, fromUnassigned: out.fromUnassigned, reclaimed: out.reclaimed, stillWaiting: out.stillWaiting });

  invalidateDashboardOnChange(res, req.merchantId); // seats in use just changed

  if (out.app.ownerUserId && out.app.ownerUserId !== req.user.id) {
    await notify([out.app.ownerUserId], 'licence.reassigned', `${seats} of ${out.app.name} given to people waiting`,
      `${req.user.email} reused ${out.fromUnassigned} unassigned and ${out.reclaimed} unused ${out.reclaimed === 1 ? 'seat' : 'seats'}. Nothing new was bought.`,
      '/licences');
  }
  res.json({
    given: out.given,
    fromUnassigned: out.fromUnassigned,
    reclaimed: out.reclaimed,
    stillWaiting: out.stillWaiting,
    item: out.pool,
  });
};

export const createRecommendation = async (req: Request, res: Response) => {
  const { app, saving } = await service.createReduceIdea(req.db, req.valid.body);
  await audit(req, 'saving.create', 'Saving', saving.id,
    `${req.user.email} suggested "${saving.title}" (${formatInr(saving.amount)} a year)`,
    { kind: 'REDUCE_QUANTITY', appId: app.id, count: req.valid.body.count, amount: saving.amount });
  invalidateDashboardOnChange(res, req.merchantId); // savings found just changed
  res.status(201).json(saving);
};
