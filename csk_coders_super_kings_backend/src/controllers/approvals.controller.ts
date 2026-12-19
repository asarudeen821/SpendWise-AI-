import type { Request, Response } from 'express';
import { announceApproval } from '../lib/approvalAnnounce';
import { User } from '../models';
import * as service from '../services/approvals.service';

const whoIs = (req: Request): service.Who => ({ id: req.user.id, role: req.role });

export const list = async (req: Request, res: Response) => {
  res.json(await service.listApprovals(req.db, whoIs(req), req.valid.query));
};

export const get = async (req: Request, res: Response) => {
  res.json(await service.getApproval(req.db, req.valid.params.id, whoIs(req)));
};

/** Audit, tell the next person and refresh the dashboard, all in the request's transaction. */
const finish = announceApproval;

export const create = async (req: Request, res: Response) => {
  const outcomes = await service.createApprovals(req.db, whoIs(req), req.valid.body.recommendationIds);
  const ownerIds = outcomes.map((o) => o.approval.recommendation?.ownerUserId).filter((x): x is string => !!x);
  const owners = ownerIds.length ? await User.find({ _id: { $in: ownerIds } }).select('name') : [];
  for (const o of outcomes) await finish(req, res, 'create', o);
  res.status(201).json({
    approvals: outcomes.map((o) => {
      const owner = owners.find((u) => u.id === o.approval.recommendation?.ownerUserId);
      return {
        id: o.approval.id,
        ref: service.refOf(o.approval),
        recommendationId: o.approval.recommendationId,
        status: o.approval.status,
        currentStep: o.approval.currentStep,
        owner: owner ? { id: owner.id, name: owner.name } : null,
        ownerName: owner?.name ?? 'the owner',
      };
    }),
  });
};

const decision = (action: service.Action, text: (body: Record<string, string | undefined>) => string | undefined) =>
  async (req: Request, res: Response) => {
    const outcome = await service.decide(req.db, req.valid.params.id, whoIs(req), action, text(req.valid.body ?? {}));
    await finish(req, res, action.replace('-', '_'), outcome);
    res.json(await service.getApproval(req.db, req.valid.params.id, whoIs(req)));
  };

export const approve = decision('approve', (b) => b.note);
export const requestChanges = decision('request-changes', (b) => b.note);
export const reject = decision('reject', (b) => b.reason);
export const resubmit = decision('resubmit', (b) => b.changes);
