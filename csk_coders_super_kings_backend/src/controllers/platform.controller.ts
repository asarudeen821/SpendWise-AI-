import type { Request, Response } from 'express';
import * as service from '../services/platform.service';

// Staff console. Audit rows are written by the service, inside the same transaction as each change.

export const listMerchants = async (req: Request, res: Response) => {
  res.json(await service.listMerchants(req, req.valid.query));
};

export const pause = async (req: Request, res: Response) => {
  const { reason } = req.valid.body as { reason: string };
  res.json(await service.setPaused(req, req.valid.params.id, true, reason));
};

export const resume = async (req: Request, res: Response) => {
  const { reason } = req.valid.body as { reason: string };
  res.json(await service.setPaused(req, req.valid.params.id, false, reason));
};

/** PATCH /merchants/:id/paused: older alias of pause / resume. */
export const setPaused = async (req: Request, res: Response) => {
  const { paused, reason } = req.valid.body as { paused: boolean; reason: string };
  res.json(await service.setPaused(req, req.valid.params.id, paused, reason));
};

export const impersonate = async (req: Request, res: Response) => {
  res.json(await service.startImpersonation(req, req.valid.params.id));
};
