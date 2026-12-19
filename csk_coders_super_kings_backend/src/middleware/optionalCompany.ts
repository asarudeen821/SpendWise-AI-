import type { RequestHandler } from 'express';
import { z } from 'zod';
import { forbidden, notFound, validation } from '../lib/errors';
import { Membership } from '../models';

/**
 * For user-level routes that may note "the company I was in". X-Merchant-Id is optional; when
 * present it must be a company the user belongs to (paused ones too: they need support most).
 */
export const optionalCompany: RequestHandler = async (req, _res, next) => {
  const header = req.header('x-merchant-id');
  req.supportMerchantId = null;
  if (header === undefined || header === '') return next();

  const parsed = z.uuid().safeParse(header);
  if (!parsed.success) throw validation({ 'X-Merchant-Id': 'Must be a company id (uuid)' });

  if (req.impersonation) {
    if (req.impersonation.merchantId !== parsed.data) throw notFound('Company not found');
  } else {
    const membership = await Membership.findOne({ userId: req.user.id, merchantId: parsed.data }).lean();
    if (!membership) throw forbidden('You are not a member of this company');
  }
  req.supportMerchantId = parsed.data;
  next();
};
