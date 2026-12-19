import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import { logger } from '../lib/logger';
import { appDecisionMail } from '../lib/mailTemplates';
import { sendMail } from '../lib/mailer';
import { formatInr } from '../lib/money';
import { notify } from '../lib/notify';
import { Merchant } from '../models';
import * as service from '../services/applications/applications.service';
import { discover, ingest } from '../services/applications/discovery.service';

const LIST_LINK = '/applications';

export const list = async (req: Request, res: Response) => {
  res.json(await service.listApplications(req.db, req.valid.query));
};

export const options = async (req: Request, res: Response) => {
  res.json(await service.applicationOptions(req.db));
};

export const create = async (req: Request, res: Response) => {
  const { app, subscription, owner } = await service.createApplication(req.db, req.valid.body);
  await audit(req, 'application.create', 'Application', app.id, `Added app ${app.name}`, {
    subscriptionId: subscription.id, ownerUserId: req.valid.body.ownerUserId, yearlyCost: subscription.annualCost,
  });
  invalidateDashboardOnChange(res, req.merchantId);
  if (req.valid.body.ownerUserId !== req.user.id) {
    await notify([req.valid.body.ownerUserId], 'application.owner', `You now own ${app.name}`,
      `${req.user.email} added ${app.name} to the company's apps with you as the owner.`, LIST_LINK);
  }
  res.status(201).json({
    application: await service.getApplicationItem(req.db, app.id),
    subscription: { id: subscription.id, name: subscription.name },
    owner,
  });
};

export const approve = async (req: Request, res: Response) => {
  const { app, subscription, owner } = await service.approveApplication(req.db, req.valid.params.id, req.valid.body, req.user.id);
  await audit(req, 'application.approve', 'Application', app.id, `Approved ${app.name}; it is now a subscription`, {
    subscriptionId: subscription.id, ownerUserId: req.valid.body.ownerUserId, yearlyCost: subscription.annualCost,
    seats: subscription.seatsPurchased,
  });
  invalidateDashboardOnChange(res, req.merchantId);
  if (req.valid.body.ownerUserId !== req.user.id) {
    await notify([req.valid.body.ownerUserId], 'application.approved', `You now own ${app.name}`,
      `${req.user.email} approved ${app.name}. It's now in Subscriptions with you as the owner.`, '/subscriptions');
  }
  res.json({
    application: await service.getApplicationItem(req.db, app.id),
    subscription: { id: subscription.id, name: subscription.name },
    owner,
  });
};

export const flag = async (req: Request, res: Response) => {
  const r = await service.flagApplication(req.db, req.valid.params.id, req.valid.body, req.user.id);
  await audit(req, 'application.flag', 'Application', r.app.id,
    r.alternative ? `Asked people to move from ${r.app.name} to ${r.alternative.name}` : `Blocked ${r.app.name}`,
    {
      action: req.valid.body.action, alternativeAppId: r.alternative?.id ?? null, savingId: r.savingId ?? null,
      amount: r.amount, people: r.audience.emails.length,
    });
  invalidateDashboardOnChange(res, req.merchantId);
  await notify(r.audience.userIds.filter((id) => id !== req.user.id), 'application.flagged', r.title, r.body, LIST_LINK);

  // Everyone seen using it gets an email once the decision is saved (not if the request fails).
  const emails = r.audience.emails;
  if (emails.length) {
    const company = (await Merchant.findById(req.merchantId).select('name'))?.name ?? 'Your company';
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      Promise.all(emails.map((to) => sendMail(appDecisionMail(to, company, r.title, r.body)))).catch((err) =>
        logger.warn({ err: (err as Error).message, requestId: req.requestId }, 'app decision mail failed'),
      );
    });
  }
  res.json({
    application: await service.getApplicationItem(req.db, r.app.id),
    notified: emails.length,
    savingId: r.savingId ?? null,
    saving: r.savingId ? { id: r.savingId, amount: r.amount, formatted: formatInr(r.amount) } : null,
  });
};

export const askOwner = async (req: Request, res: Response) => {
  const { app, owner } = await service.askOwner(req.db, req.valid.params.id, req.valid.body, req.user.id);
  await audit(req, 'application.ask_owner', 'Application', app.id, `Asked ${owner} to review ${app.name}`, {
    ownerUserId: req.valid.body.ownerUserId,
  });
  if (req.valid.body.ownerUserId !== req.user.id) {
    const note = req.valid.body.note ? ` Note: ${req.valid.body.note}` : '';
    await notify([req.valid.body.ownerUserId], 'application.review', `Please review ${app.name}`,
      `${req.user.email} asked you to decide whether the company should approve ${app.name}.${note}`,
      `${LIST_LINK}?status=UNDER_REVIEW`);
  }
  res.json({ application: await service.getApplicationItem(req.db, app.id), owner });
};

export const undo = async (req: Request, res: Response) => {
  const { app, undone } = await service.undoDecision(req.db, req.valid.params.id, req.user.id);
  await audit(req, 'application.undo', 'Application', app.id, `Undid the last decision on ${app.name}`, { undone });
  invalidateDashboardOnChange(res, req.merchantId);
  res.json({ application: await service.getApplicationItem(req.db, app.id), undone });
};

export const discoveries = async (req: Request, res: Response) => {
  const stored = await ingest(req.db, req.valid.body.events);
  const result = await discover(req.db, new Date());
  await audit(req, 'application.discoveries', 'Application', null,
    `Sent ${req.valid.body.events.length} sign-in / card / expense lines`,
    { received: req.valid.body.events.length, stored, matched: result.matched, newApps: result.newApps.map((a) => a.name) });
  if (result.newApps.length) invalidateDashboardOnChange(res, req.merchantId);
  res.json({ received: req.valid.body.events.length, stored, matched: result.matched, newApps: result.newApps });
};
