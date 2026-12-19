import type { Request, Response } from 'express';
import { notify } from '../lib/notify';
import { auditUser } from '../lib/userAudit';
import { deviceLabel } from '../services/auth.service';
import * as service from '../services/profile.service';

// User-level routes (no company header). Every change is audited under the user's company
// (last used, else first) or at platform level; see lib/userAudit.ts.

const PROVIDER_NAME = { google: 'Google', microsoft: 'Microsoft' } as const;

export const get = async (req: Request, res: Response) => {
  res.json(await service.getProfile(req.user.id));
};

export const update = async (req: Request, res: Response) => {
  const { changed, profile } = await service.updateProfile(req.user.id, req.valid.body);
  if (changed.length) {
    await auditUser(req, {
      action: 'profile.update',
      summary: `${req.user.email} updated their profile (${changed.join(', ')})`,
      meta: { fields: changed }, // names only: no phone numbers in the audit log
    });
  }
  res.json(profile);
};

/** POST /api/profile/avatar: multipart `photo`, or JSON { initials, colour }. */
export const setAvatar = async (req: Request, res: Response) => {
  if (req.file) {
    const avatar = await service.setPhotoAvatar(req.user.id, req.file.buffer);
    await auditUser(req, { action: 'profile.avatar_photo', summary: `${req.user.email} uploaded a profile photo` });
    return res.json({ avatar });
  }
  const avatar = await service.setInitialsAvatar(req.user.id, req.valid.body);
  await auditUser(req, {
    action: 'profile.avatar_initials',
    summary: `${req.user.email} chose an initials avatar`,
    meta: { colour: req.valid.body.colour },
  });
  res.json({ avatar });
};

/** GET /api/avatars/:id.webp: public, cacheable forever (a new upload gets a new id). */
export const avatarImage = async (req: Request, res: Response) => {
  const row = await service.getAvatarImage(req.valid.params.id);
  res.set({
    'Content-Type': row.mime,
    'Cache-Control': 'public, max-age=31536000, immutable',
    // helmet sends same-origin by default, which would stop the web app's <img> from loading it
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'X-Content-Type-Options': 'nosniff',
  });
  res.send(row.image);
};

export const changePassword = async (req: Request, res: Response) => {
  const r = await service.changePassword(req.user.id, req.user.sessionId, req.valid.body);
  await auditUser(req, {
    action: r.hadPassword ? 'auth.password_changed' : 'auth.password_set',
    summary: `${req.user.email} ${r.hadPassword ? 'changed' : 'set'} their password`,
    meta: { otherSessionsRevoked: r.revoked },
  });
  await service.sendPasswordChangedMail(r.user, deviceLabel(req.get('user-agent') ?? ''), r.hadPassword, r.revoked);
  res.json({ changed: true, otherSessionsRevoked: r.revoked });
};

export const connectProvider = async (req: Request, res: Response) => {
  res.json(await service.connectProvider(req.user.id, req.user.sessionId, req.valid.params.provider));
};

export const disconnectProvider = async (req: Request, res: Response) => {
  const provider = req.valid.params.provider as keyof typeof PROVIDER_NAME;
  await service.disconnectProvider(req.user.id, provider);
  await auditUser(req, {
    action: 'auth.provider_unlinked',
    summary: `${req.user.email} disconnected their ${PROVIDER_NAME[provider]} account`,
    meta: { provider },
  });
  res.status(204).end();
};

export const listSessions = async (req: Request, res: Response) => {
  res.json(await service.listSessions(req.user.id, req.user.sessionId, req.valid.query));
};

export const revokeSession = async (req: Request, res: Response) => {
  const s = await service.revokeSession(req.user.id, req.user.sessionId, req.valid.params.id);
  await auditUser(req, {
    action: 'auth.session_revoked',
    entityType: 'Session',
    entityId: s.id,
    summary: `${req.user.email} signed out ${s.deviceLabel}`,
    meta: { deviceLabel: s.deviceLabel },
  });
  res.status(204).end();
};

export const revokeOtherSessions = async (req: Request, res: Response) => {
  const revoked = await service.revokeOtherSessions(req.user.id, req.user.sessionId);
  if (revoked > 0) {
    await auditUser(req, {
      action: 'auth.sessions_revoked',
      entityType: 'Session',
      entityId: null,
      summary: `${req.user.email} signed out ${revoked} other ${revoked === 1 ? 'session' : 'sessions'}`,
      meta: { revoked },
    });
  }
  res.json({ revoked });
};

/** DELETE /api/memberships/:merchantId */
export const leaveCompany = async (req: Request, res: Response) => {
  const merchantId: string = req.valid.params.merchantId;
  const r = await service.leaveCompany(req.user.id, merchantId);
  // Recorded in THAT company's log (the user is no longer a member, but the company should see it),
  // and its owners and admins are told, in one tenant transaction.
  await auditUser(
    req,
    {
      action: 'membership.left',
      entityType: 'Membership',
      entityId: req.user.id,
      summary: `${req.user.email} left ${r.merchantName}`,
      meta: { role: r.role },
      merchantId,
    },
    () => notify(r.tellIds, 'membership.left', `${req.user.email} left ${r.merchantName}`, `They were ${r.role}.`, '/settings/team'),
  );
  res.status(204).end();
};
