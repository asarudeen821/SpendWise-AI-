import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import { notify } from '../lib/notify';
import * as service from '../services/subscriptionDetail.service';

export const get = async (req: Request, res: Response) => {
  res.json(await service.getDetail(req.db, req.valid.params.id));
};

export const usage = async (req: Request, res: Response) => {
  res.json(await service.usage(req.db, req.valid.params.id, req.valid.query.months));
};

export const seats = async (req: Request, res: Response) => {
  res.json(await service.seats(req.db, req.valid.params.id, req.valid.query));
};

/** One audit row per field that changed, each with the old and the new value. */
export const update = async (req: Request, res: Response) => {
  const out = await service.updateSubscription(req.db, { id: req.user.id, role: req.role }, req.valid.params.id, req.valid.body);
  const sub = out.subscription;
  for (const c of out.changes) {
    await audit(req, 'subscription.update', 'Subscription', sub.id, `Changed ${c.label} of ${sub.name} from ${c.fromText} to ${c.toText}`, {
      field: c.field, from: c.from, to: c.to,
    });
  }
  const owner = out.changes.find((c) => c.field === 'ownerUserId');
  if (owner && typeof owner.to === 'string' && owner.to !== req.user.id) {
    await notify([owner.to], 'subscription.owner', `You now own ${sub.name}`, `${sub.name} was given to you.`, `/subscriptions/${sub.appId}`);
  }
  if (out.changes.length) invalidateDashboardOnChange(res, req.merchantId);
  res.json(sub);
};

export const reassignSeat = async (req: Request, res: Response) => {
  const out = await service.reassignSeat(req.db, { id: req.user.id, role: req.role }, req.valid.params.id, req.valid.params.seatId, req.valid.body.personId);
  await audit(req, 'subscription.seat_reassign', 'Subscription', req.valid.params.id, `Gave a ${out.app} seat from ${out.from?.name ?? 'nobody'} to ${out.to.name}`, {
    seatId: out.seat.seatId, from: out.from?.id ?? null, to: out.to.id,
  });
  res.json(out.seat);
};

export const withdraw = async (req: Request, res: Response) => {
  const out = await service.withdrawSuggestion(req.db, { id: req.user.id, role: req.role }, req.valid.params.id);
  await audit(req, 'approval.withdraw', 'Approval', out.approvalId, `Withdrew ${out.ref}: ${out.title}`, { ref: out.ref, recommendationId: out.recommendationId, subscriptionId: req.valid.params.id });
  invalidateDashboardOnChange(res, req.merchantId);
  res.json({ approval: out.approval });
};
