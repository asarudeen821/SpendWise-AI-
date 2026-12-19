import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { formatInr } from '../lib/money';
import * as service from '../services/recommendations.service';
import { runEngine } from '../services/recommendationEngine';

const whoIs = (req: Request): service.Who => ({ id: req.user.id, role: req.role });

export const list = async (req: Request, res: Response) => {
  res.json(await service.listRecommendations(req.db, req.valid.query));
};

export const dismiss = async (req: Request, res: Response) => {
  const reason: string | undefined = req.valid.body?.reason;
  const { before, recommendation: r } = await service.dismiss(req.db, req.valid.params.id, whoIs(req), reason);
  await audit(req, 'recommendation.dismiss', 'Recommendation', r.id,
    `${req.user.email} set aside "${r.title}" (${formatInr(r.yearlySaving)} a year) for 90 days`,
    { from: before, amount: r.yearlySaving, reason: reason ?? null, until: r.dismissedUntil?.toISOString() ?? null });
  res.json(service.serializeRecommendation(r));
};

export const restore = async (req: Request, res: Response) => {
  const { before, recommendation: r } = await service.restore(req.db, req.valid.params.id, whoIs(req));
  await audit(req, 'recommendation.restore', 'Recommendation', r.id, `${req.user.email} brought back "${r.title}"`, { from: before });
  res.json(service.serializeRecommendation(r));
};

/** Run the rule engine now, e.g. after an import. The nightly job does the same for every company. */
export const refresh = async (req: Request, res: Response) => {
  const out = await runEngine(req.db, { rewrite: true });
  await audit(req, 'recommendation.refresh', 'Recommendation', null, `${req.user.email} refreshed the savings ideas`, { ...out });
  res.json(out);
};
