import type { Request, Response } from 'express';
import * as service from '../services/search.service';
import type { SearchQuery } from '../validators/search';

/** GET /api/search?q=: apps, vendors, people and contracts of this company (read only, so no audit). */
export const search = async (req: Request, res: Response) => {
  const { q } = req.valid.query as SearchQuery;
  res.json(await service.search(req.db, q));
};
