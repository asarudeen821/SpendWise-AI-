import type { Request, Response } from 'express';
import * as service from '../services/help.service';

export const list = (req: Request, res: Response) => {
  res.json(service.listArticles(req.valid.query));
};

export const get = (req: Request, res: Response) => {
  res.json(service.getArticle(req.valid.params.slug));
};
