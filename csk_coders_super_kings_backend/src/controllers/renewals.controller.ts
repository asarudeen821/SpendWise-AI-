import type { Request, Response } from 'express';
import { announceApproval } from '../lib/approvalAnnounce';
import { audit } from '../lib/audit';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import { unprocessable } from '../lib/errors';
import { formatInr } from '../lib/money';
import { notify } from '../lib/notify';
import { Membership, Merchant } from '../models';
import { refOf, type Who } from '../services/approvals.service';
import { dayMonth } from '../services/people/people.service';
import { icsFileName, icsFor } from '../services/renewals/ics';
import * as service from '../services/renewals/renewals.service';

const whoIs = (req: Request): Who => ({ id: req.user.id, role: req.role });

const slugOf = async (merchantId: string) => (await Merchant.findById(merchantId).select('slug'))?.slug ?? '';

function sendCalendar(res: Response, fileName: string, text: string) {
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(text);
}

/** GET /api/renewals */
export const list = async (req: Request, res: Response) => {
  res.json(await service.listRenewals(req.db, req.valid.query));
};

/** GET /api/renewals/ics?window=: every notice date still ahead in the window, in one calendar file. */
export const icsAll = async (req: Request, res: Response) => {
  const window = req.valid.query.window as service.RenewalWindow;
  const items = (await service.loadRenewals(req.db)).filter(
    (i) => !i.noticePassed && (window === 'all' || i.daysToRenewal <= Number(window)),
  );
  sendCalendar(res, `renewal-notice-dates-${window === 'all' ? 'all' : `${window}-days`}.ics`, icsFor(items, await slugOf(req.merchantId)));
};

/** GET /api/renewals/:id/ics */
export const ics = async (req: Request, res: Response) => {
  const item = await service.getRenewal(req.db, req.valid.params.id as string);
  if (item.noticePassed) {
    throw unprocessable(`The notice date for ${item.app} has passed, so it renews automatically`, 'NOTICE_PASSED');
  }
  sendCalendar(res, icsFileName(item.app), icsFor([item], await slugOf(req.merchantId)));
};

const CHOICE_WORDS: Record<service.DecisionInput['choice'], string> = {
  RENEW: 'renew as is',
  CHANGE: 'change',
  CANCEL: 'cancel',
};

/** POST /api/renewals/:id/decision */
export const decideHandler = async (req: Request, res: Response) => {
  const id = req.valid.params.id as string;
  const input = req.valid.body as service.DecisionInput;
  const out = await service.decide(req.db, whoIs(req), id, input);
  const { item, decision, idea, outcome } = out;
  const amount = idea ? idea.yearlySaving : item.yearlyCost.value;

  // Ids, choice, seats and amount only: no names, emails or note text in the audit meta
  await audit(req, 'renewal.decide', item.kind === 'APP' ? 'App' : 'Contract', item.id,
    `${req.user.email} decided to ${CHOICE_WORDS[input.choice]} ${item.app} (renews ${item.renewalDate})`,
    { decisionId: decision.id, choice: input.choice, seats: decision.seats, amount,
      recommendationId: idea?.id ?? null, approvalId: outcome?.approval.id ?? null });
  if (outcome) await announceApproval(req, res, 'create', outcome);

  // Procurement and the app owner hear about it; never the person who decided
  const procurement = (await Membership.find({ merchantId: req.merchantId, role: 'PROCUREMENT' }).select('userId')).map((m) => m.userId);
  const to = [...procurement, item.owner?.id].filter((u): u is string => !!u && u !== req.user.id);
  const title = input.choice === 'RENEW'
    ? `${item.app}: renewing as is`
    : `${item.app}: ${input.choice === 'CANCEL' ? 'Cancel' : 'Change'} sent for approval`;
  const body = input.choice === 'RENEW'
    ? `Decided to renew on ${dayMonth(item.renewalDate)} as is (${item.yearlyCost.formatted} a year).`
    : `${refOf(outcome!.approval)} would save ${formatInr(amount)} a year. The notice date is ${dayMonth(item.noticeDate)}.`;
  await notify(to, 'renewal.decided', title, body, `/renewals?app=${item.id}`);

  invalidateDashboardOnChange(res, req.merchantId);
  res.status(201).json({
    decision: {
      id: decision.id, choice: decision.choice, seats: decision.seats, note: decision.note,
      decidedAt: decision.decidedAt, decidedBy: item.decision?.decidedBy ?? null,
    },
    idea: idea ? { id: idea.id, action: idea.action, title: idea.title, yearlySaving: { value: idea.yearlySaving, formatted: formatInr(idea.yearlySaving) } } : null,
    approval: outcome ? { id: outcome.approval.id, ref: refOf(outcome.approval) } : null,
    item,
  });
};

/** POST /api/renewals/:id/decision/undo */
export const undoHandler = async (req: Request, res: Response) => {
  const id = req.valid.params.id as string;
  const out = await service.undoDecision(req.db, whoIs(req), id);
  await audit(req, 'renewal.decide.undo', out.item.kind === 'APP' ? 'App' : 'Contract', out.item.id,
    `${req.user.email} took back the decision to ${CHOICE_WORDS[out.choice]} ${out.item.app}`,
    { choice: out.choice, removed: out.removed });
  invalidateDashboardOnChange(res, req.merchantId);
  res.json({ item: out.item, choice: out.choice, removed: out.removed });
};
