import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { invalidateDashboard } from '../lib/dashboardCache';
import { logger } from '../lib/logger';
import { ingestUsage } from '../services/usage/ingest.service';
import { refreshUsageViews } from '../services/usage/refresh.service';
import * as service from '../services/usage/usage.service';
import type { UsageEventsBody } from '../validators/usage';

export const summary = async (req: Request, res: Response) => {
  res.json(await service.usageSummary(req.db, req.valid.query));
};

export const trend = async (req: Request, res: Response) => {
  res.json(await service.usageTrend(req.db, req.valid.query));
};

export const byTeam = async (req: Request, res: Response) => {
  res.json(await service.usageByTeam(req.db, req.valid.query));
};

export const apps = async (req: Request, res: Response) => {
  res.json(await service.usageApps(req.db, req.valid.query));
};

/**
 * POST /api/usage/events: usage from an import or a connector.
 * The events commit with the request's transaction; then the connection is given back and usage_daily is
 * rebuilt, so the charts show the new numbers when the response arrives.
 */
export const ingest = async (req: Request, res: Response) => {
  const body = req.valid.body as UsageEventsBody;
  const out = await ingestUsage(req.db, body.events, 'IMPORT');
  // Counts only: no emails or app names in the audit trail
  await audit(req, 'usage.import', 'UsageEvent', null,
    `${req.user.email} imported ${out.stored} usage ${out.stored === 1 ? 'record' : 'records'}`,
    { received: out.received, stored: out.stored, unmatched: out.unmatched });
  await req.releaseDb();

  let refreshed = true;
  try {
    await refreshUsageViews(req.merchantId);
  } catch (e) {
    refreshed = false; // the nightly refresh picks them up
    logger.error({ err: (e as Error).message, requestId: req.requestId }, 'usage refresh after import failed');
  }
  service.clearUsageCache(req.merchantId);
  invalidateDashboard(req.merchantId as string); // seats in use changed
  res.status(201).json({ ...out, refreshed });
};
