import type { Request, Response } from 'express';
import * as service from '../services/overview.service';

export const get = async (req: Request, res: Response) => {
  res.json(await service.overview(req.db));
};
