import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import { validation } from '../lib/errors';
import { runEngine } from '../services/recommendationEngine';
import * as imports from '../services/importPipeline.service';
import * as service from '../services/integrations.service';

export const list = async (req: Request, res: Response) => {
  res.json(await service.listIntegrations(req.db));
};

export const connect = async (req: Request, res: Response) => {
  const { token, returnTo } = req.valid.body;
  const out = await service.connect(req.db, req.user.id, req.valid.params.key, token, returnTo);
  if (out.kind === 'redirect') {
    res.json({ redirectUrl: out.url });
    return;
  }
  await audit(req, 'integration.connect', 'Integration', null, `Connected ${out.integration.name}`, { key: out.integration.key });
  invalidateDashboardOnChange(res, req.merchantId);
  res.status(201).json({ integration: out.integration });
};

/** Runs the sync now. A system that fails is saved as "Needs attention" and answers 200, so the screen can show why. */
export const sync = async (req: Request, res: Response) => {
  const out = await service.sync(req.db, req.valid.params.key);
  await audit(req, 'integration.sync', 'Integration', null, out.ok ? `Synced ${out.integration.name}` : `Syncing ${out.integration.name} failed`, {
    key: out.integration.key, ok: out.ok, records: out.records,
  });
  invalidateDashboardOnChange(res, req.merchantId);
  res.json({ ...out.integration, ok: out.ok });
};

export const disconnect = async (req: Request, res: Response) => {
  const out = await service.disconnect(req.db, req.valid.params.key);
  await audit(req, 'integration.disconnect', 'Integration', null, `Disconnected ${out.name}`, { key: out.key });
  invalidateDashboardOnChange(res, req.merchantId);
  res.json(out);
};

export const dataChecks = async (req: Request, res: Response) => {
  res.json(await service.dataChecks(req.db));
};

/** The provider sends the browser here (no token): the service finds the company from the one-time state. */
export const oauthCallback = async (req: Request, res: Response) => {
  const params = Object.fromEntries(Object.entries(req.query).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  res.redirect(await service.finishOAuth(req.valid.params.provider, params));
};

// ---- imports
export const upload = async (req: Request, res: Response) => {
  if (!req.file) throw validation({ file: 'Choose a file' });
  const source = typeof req.body?.source === 'string' && req.body.source ? req.body.source : undefined;
  res.json(await imports.previewFile(req.db, req.user.id, req.valid.params.kind, req.file, source));
};

export const commit = async (req: Request, res: Response) => {
  const { batch, kind, saved } = await imports.commitBatch(req.db, req.valid.params.id, req.valid.body.skipRows);
  await audit(req, 'import.commit', 'Import', batch.id, `Imported ${saved} ${saved === 1 ? 'row' : 'rows'} from ${batch.fileName}`, {
    kind, rows: saved, source: batch.sourceKey,
  });
  await runEngine(req.db); // new data may mean new ideas
  invalidateDashboardOnChange(res, req.merchantId);
  res.json({ added: saved, kind });
};
