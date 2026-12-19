import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import { notify } from '../lib/notify';
import * as service from '../services/subscriptions.service';

const whoIs = (req: Request): service.Who => ({ id: req.user.id, role: req.role });

export const list = async (req: Request, res: Response) => {
  res.json(await service.listSubscriptions(req.db, req.valid.query));
};

export const options = async (req: Request, res: Response) => {
  res.json(await service.options(req.db));
};

/** Same filters and order as the list, sent a page at a time so a big company does not fill memory. */
export const exportCsv = async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="spendwise-subscriptions.csv"');
  res.write(`﻿${service.csvHeader()}`);
  let rows = 0;
  for await (const s of service.eachSubscription(req.db, req.valid.query)) {
    res.write(service.csvLine(s));
    rows++;
  }
  await audit(req, 'subscription.export', 'Subscription', null, `Exported ${rows} subscriptions to CSV`, { rows, filter: req.valid.query.filter ?? null });
  res.end();
};

export const create = async (req: Request, res: Response) => {
  const input = req.valid.body;
  const sub = await service.createSubscription(req.db, req.valid.body, req.file, req.user.id);
  await audit(req, 'subscription.create', 'Subscription', sub.id, `Added subscription ${sub.name}`, {
    app: sub.name, vendor: sub.vendor?.name, plan: sub.plan, seatsPaid: sub.seatsPaid, yearlyCost: sub.yearlyCost,
    contractId: sub.contract?.id ?? null, source: input.source ?? 'MANUAL',
  });
  if (sub.owner && sub.owner.id !== req.user.id) {
    await notify([sub.owner.id], 'subscription.owner', `You own ${sub.name}`, `${sub.name} was added and you are its owner.`, `/subscriptions/${sub.appId}`);
  }
  invalidateDashboardOnChange(res, req.merchantId);
  res.status(201).json(sub);
};

export const bulk = async (req: Request, res: Response) => {
  const out = await service.bulkUpdate(req.db, whoIs(req), req.valid.body);
  const { ownerUserId, departmentId } = req.valid.body;
  await audit(req, 'subscription.bulk_update', 'Subscription', null, `Changed ${out.updated} subscriptions`, {
    ids: out.ids, apps: out.names, ownerUserId: ownerUserId ?? null, departmentId: departmentId ?? null,
    changed: [ownerUserId !== undefined && 'owner', departmentId !== undefined && 'department'].filter(Boolean),
  });
  if (ownerUserId && ownerUserId !== req.user.id) {
    await notify([ownerUserId], 'subscription.owner', `You now own ${out.updated} ${out.updated === 1 ? 'app' : 'apps'}`, out.names.slice(0, 5).join(', '), '/subscriptions');
  }
  invalidateDashboardOnChange(res, req.merchantId);
  res.json({ updated: out.updated });
};
