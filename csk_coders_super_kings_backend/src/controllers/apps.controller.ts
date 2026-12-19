import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import * as service from '../services/apps.service';

export const list = async (req: Request, res: Response) => {
  res.json(await service.listApps(req.db, req.valid.query));
};

export const get = async (req: Request, res: Response) => {
  res.json(service.serializeApp(await service.getApp(req.db, req.valid.params.id)));
};

export const create = async (req: Request, res: Response) => {
  const app = await service.createApp(req.db, req.valid.body);
  await audit(req, 'app.create', 'App', app.id, `Added app ${app.name}`, {
    name: app.name, vendorId: app.vendorId, annualCost: app.annualCost, seatsPurchased: app.seatsPurchased,
  });
  res.status(201).json(service.serializeApp(app));
};

export const update = async (req: Request, res: Response) => {
  const app = await service.updateApp(req.db, req.valid.params.id, req.valid.body, { userId: req.user.id, role: req.role });
  await audit(req, 'app.update', 'App', app.id, `Updated app ${app.name}`, { changed: Object.keys(req.valid.body) });
  res.json(service.serializeApp(app));
};

export const remove = async (req: Request, res: Response) => {
  const app = await service.deleteApp(req.db, req.valid.params.id);
  await audit(req, 'app.delete', 'App', app.id, `Deleted app ${app.name}`, { name: app.name });
  res.status(204).end();
};
