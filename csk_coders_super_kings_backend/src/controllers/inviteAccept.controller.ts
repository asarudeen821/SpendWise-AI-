import type { Request, Response } from 'express';
import { setRefreshCookie } from '../lib/cookies';
import * as service from '../services/inviteAccept.service';
import { clientCtx, recordAuth, signedInBody } from './authAudit';

export const preview = async (req: Request, res: Response) => {
  res.json(await service.previewInvite(req.valid.params.token));
};

export const accept = async (req: Request, res: Response) => {
  // req.user is only set when the caller sent a valid Bearer token (optionalAuth)
  const acceptor = req.user ? { id: req.user.id, email: req.user.email } : undefined;
  const r = await service.acceptInvite(req.valid.params.token, req.valid.body, acceptor, clientCtx(req), req.requestId);

  if (r.kind === 'signedIn') {
    setRefreshCookie(res, r.session.refreshToken, false);
    await recordAuth(req, r.session.userRow, r.session.sessionId, r.company.id, [
      {
        action: 'auth.sign_in',
        summary: `${r.session.user.email} signed in`,
        meta: { deviceLabel: r.session.deviceLabel, remember: false },
      },
    ]);
    res.status(201).json({ ...signedInBody(r.session), company: r.company, role: r.role });
    return;
  }
  res.json({ user: r.user, memberships: r.memberships, company: r.company, role: r.role });
};
