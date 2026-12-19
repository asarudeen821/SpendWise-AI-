import type { Request, Response } from 'express';
import { cachedDashboard } from '../lib/dashboardCache';
import * as service from '../services/dashboard.service';

/** Cached per company for 5 minutes; approvals, executions and imports invalidate it. */
export const summary = async (req: Request, res: Response) => {
  res.json(await cachedDashboard(req.merchantId, () => service.dashboardSummary(req.db)));
};

/** Depends on who is asking (approvals waiting on them), so it is never cached. */
export const nextSteps = async (req: Request, res: Response) => {
  res.json({ items: await service.nextSteps(req.db, { id: req.user.id, role: req.role }) });
};
