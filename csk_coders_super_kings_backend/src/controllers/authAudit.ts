import type { Request } from 'express';
import { writeAudit } from '../lib/audit';
import { withTenant } from '../lib/tenant';
import type { ClientCtx, SignedIn } from '../services/auth.service';

export const clientCtx = (req: Request): ClientCtx => ({
  ip: req.ip ?? '',
  userAgent: req.get('user-agent') ?? '',
});

export type AuthAction =
  | 'auth.sign_in' | 'auth.sign_out' | 'auth.sign_out_all' | 'auth.2fa_passed' | 'auth.new_device'
  | 'auth.2fa_enabled' | 'auth.2fa_disabled' | 'auth.backup_codes_regenerated';

export interface AuthEvent {
  action: AuthAction;
  summary: string;
  meta: Record<string, unknown>;
}

/**
 * Sign-in / sign-out style events are recorded in the audit log of the user's company (last used,
 * else first), all in one transaction together with any notification. Users with no company
 * (platform admins) are recorded at platform level (no company, no notification).
 */
export async function recordAuth(
  req: Request,
  user: { id: string; email: string; isPlatformAdmin: boolean },
  sessionId: string,
  merchantId: string | null,
  events: AuthEvent[],
  afterAudit?: () => Promise<void>,
) {
  // The actor and the company are passed to the audit log directly; the request itself is not changed.
  const who = { merchantId, actorId: user.id, requestId: req.requestId ?? null };
  const write = async () => {
    for (const e of events) await writeAudit(who, e.action, 'Session', sessionId, e.summary, e.meta);
    if (merchantId && afterAudit) await afterAudit();
  };
  if (merchantId) await withTenant(merchantId, write);
  else await write();
}

export const signedInBody = (r: SignedIn) => ({
  accessToken: r.accessToken,
  user: r.user,
  memberships: r.memberships,
});
