import type { Request } from 'express';
import { User } from '../models';
import { auditMerchantId } from '../services/auth.service';
import { audit } from './audit';
import { withTenant } from './tenant';

export interface UserAuditEvent {
  action: string;
  summary: string;
  entityType?: string; // default 'User'
  entityId?: string | null; // default the signed-in user
  meta?: Record<string, unknown>;
  /** Company to record under; default: the user's last-used company, else their first, else platform level. */
  merchantId?: string | null;
}

/**
 * Audit a change a user made to their own account (user-level routes have no tenant). The row goes to
 * the audit log of the user's company, inside a tenant transaction so RLS accepts it, or at platform
 * level when the user belongs to no company. `after` runs in the same transaction (e.g. notify()).
 */
export async function auditUser(req: Request, e: UserAuditEvent, after?: () => Promise<void>) {
  let merchantId = e.merchantId;
  if (merchantId === undefined) {
    const user = await User.findById(req.user.id);
    merchantId = user ? await auditMerchantId(user) : null;
  }
  req.merchantId = merchantId as string;
  const write = async () => {
    await audit(req, e.action, e.entityType ?? 'User', e.entityId === undefined ? req.user.id : e.entityId, e.summary, e.meta);
    if (merchantId && after) await after();
  };
  if (merchantId) await withTenant(merchantId, write);
  else await write();
}
