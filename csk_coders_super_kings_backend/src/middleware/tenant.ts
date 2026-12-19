import type { RequestHandler } from 'express';
import { z } from 'zod';
import { Membership, Merchant, PlatformImpersonation } from '../models';
import type { Role } from '../models/Membership';
import { TenantDb, runInTenant } from '../lib/tenant';
import { writeAudit } from '../lib/audit';
import { forbidden, notFound, validation } from '../lib/errors';

/**
 * 'SpendWise staff viewed your company', once per read-only token. The atomic findOneAndUpdate
 * claims the token once, so parallel first requests still write one row.
 */
async function logStaffViewOnce(jti: string, merchantId: string, staffId: string, requestId: string) {
  const claimed = await PlatformImpersonation.findOneAndUpdate(
    { _id: jti, viewedLoggedAt: null },
    { $set: { viewedLoggedAt: new Date() } },
    { returnDocument: 'before' },
  );
  if (!claimed) return;
  await writeAudit(
    { merchantId, actorId: staffId, requestId },
    'platform.view',
    'Merchant',
    merchantId,
    'SpendWise staff viewed your company',
    { merchantId },
  );
}

/**
 * Resolves the company from X-Merchant-Id using the caller's Membership (403 if none or the
 * company is paused), then attaches req.db (a MongoDB tenant-scoped handle) and runs the
 * rest of the request inside the tenant AsyncLocalStorage context.
 */
export const tenant: RequestHandler = async (req, _res, next) => {
  const parsed = z.uuid().safeParse(req.header('x-merchant-id'));
  if (!parsed.success) {
    throw validation({ 'X-Merchant-Id': 'A company id (uuid) is required' }, 'X-Merchant-Id header is required');
  }
  const merchantId = parsed.data;

  let role: Role;
  const staffView = req.impersonation;
  if (staffView) {
    if (staffView.merchantId !== merchantId) throw notFound('Company not found');
    const merchant = await Merchant.findById(merchantId).select('_id').lean();
    if (!merchant) throw notFound('Company not found');
    role = 'VIEWER';
    await logStaffViewOnce(staffView.jti, merchantId, req.user.id, req.requestId);
  } else {
    const membership = await Membership.findOne({ userId: req.user.id, merchantId });
    const merchant = membership ? await Merchant.findById(merchantId) : null;
    if (!membership || !merchant) throw forbidden('You are not a member of this company');
    if (merchant.paused) throw forbidden('This company is paused', 'COMPANY_PAUSED');
    role = membership.role;
  }

  req.merchantId = merchantId;
  req.role = role;
  req.db = new TenantDb(merchantId);
  req.releaseDb = async () => {};
  runInTenant({ merchantId }, () => next());
};
