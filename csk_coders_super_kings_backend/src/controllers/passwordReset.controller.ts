import type { Request, Response } from 'express';
import * as service from '../services/passwordReset.service';

/** Always 200, whether or not the email has an account. */
export const forgot = async (req: Request, res: Response) => {
  await service.requestReset(req.valid.body.email);
  res.json({ ok: true });
};

export const reset = async (req: Request, res: Response) => {
  await service.resetPassword(req.valid.body.token, req.valid.body.password, req.requestId);
  res.json({ ok: true });
};
