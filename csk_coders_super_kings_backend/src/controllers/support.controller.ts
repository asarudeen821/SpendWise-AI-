import type { Request, Response } from 'express';
import * as service from '../services/support.service';

export const createTicket = async (req: Request, res: Response) => {
  const ticket = await service.createTicket(
    { userId: req.user.id, email: req.user.email, requestId: req.requestId ?? null },
    req.supportMerchantId ?? null,
    req.valid.body,
    req.file ? { buffer: req.file.buffer, mimetype: req.file.mimetype, size: req.file.size } : undefined,
    req.header('user-agent'),
  );
  res.status(201).json(service.serializeTicket(ticket));
};
