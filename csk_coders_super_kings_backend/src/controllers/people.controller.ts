import type { Request, Response } from 'express';
import { announceApproval } from '../lib/approvalAnnounce';
import { audit } from '../lib/audit';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import { refOf, type Who } from '../services/approvals.service';
import { ideasFromPerson, undoFromPerson } from '../services/people/fromPerson.service';
import { listUnmatched } from '../services/people/identity';
import * as service from '../services/people/people.service';

const whoIs = (req: Request): Who => ({ id: req.user.id, role: req.role });

export const list = async (req: Request, res: Response) => {
  res.json(await service.listPeople(req.db, req.valid.query));
};

export const get = async (req: Request, res: Response) => {
  res.json(await service.getPerson(req.db, req.valid.params.id));
};

export const unmatched = async (req: Request, res: Response) => {
  res.json(await listUnmatched(req.db, req.valid.query));
};

/** POST /api/recommendations/from-person/:id */
export const fromPerson = async (req: Request, res: Response) => {
  const personId = req.valid.params.id as string;
  const out = await ideasFromPerson(req.db, whoIs(req), personId, req.valid.body.subscriptionIds);
  const seats = `${out.ideas.length} ${out.ideas.length === 1 ? 'seat' : 'seats'}`;
  // Ids and counts only: no names or emails in the audit trail's meta
  await audit(req, 'recommendation.from_person', 'Employee', personId,
    `${req.user.email} sent ${seats} of ${out.personName} for approval (${out.total.formatted} a year)`,
    { recommendationIds: out.ideas.map((i) => i.id), approvalIds: out.outcomes.map((o) => o.approval.id), skipped: out.skipped.length, amount: out.total.value });
  for (const o of out.outcomes) await announceApproval(req, res, 'create', o);
  invalidateDashboardOnChange(res, req.merchantId);
  res.status(201).json({
    ideas: out.ideas,
    approvals: out.outcomes.map((o) => ({ id: o.approval.id, ref: refOf(o.approval), recommendationId: o.approval.recommendationId, currentStep: o.approval.currentStep })),
    skipped: out.skipped,
    total: out.total,
  });
};

/** POST /api/recommendations/from-person/:id/undo */
export const undoFromPersonHandler = async (req: Request, res: Response) => {
  const personId = req.valid.params.id as string;
  const out = await undoFromPerson(req.db, whoIs(req), personId, req.valid.body.approvalIds);
  await audit(req, 'recommendation.from_person.undo', 'Employee', personId,
    `${req.user.email} took back ${out.undone} ${out.undone === 1 ? 'approval' : 'approvals'} sent from People`,
    { approvalIds: req.valid.body.approvalIds, removed: out.removed, reopened: out.reopened });
  invalidateDashboardOnChange(res, req.merchantId);
  res.json(out);
};
