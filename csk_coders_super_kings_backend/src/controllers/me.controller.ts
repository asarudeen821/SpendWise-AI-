import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import * as service from '../services/me.service';
import * as authService from '../services/auth.service';

export const memberships = async (req: Request, res: Response) => {
  res.json(await service.listMemberships(req.user.id));
};

export const update = async (req: Request, res: Response) => {
  const result = await service.setLastMerchant(req.user.id, req.valid.body.lastMerchantId);
  await audit(req, 'me.switch_company', 'User', req.user.id, 'Opened a company', { merchantId: result.lastMerchantId });
  res.json(result);
};

/** GET /api/me: the signed-in user (with isPlatformAdmin, which the staff console checks). */
export const getMe = async (req: Request, res: Response) => {
  res.json((await authService.me(req.user.id)).user);
};
