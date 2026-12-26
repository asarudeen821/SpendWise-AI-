import type { Request, Response } from 'express';
import { primaryWebOrigin } from '../config/env';
import { verifyAccessToken } from '../lib/auth';
import { REFRESH_COOKIE, clearRefreshCookie, readCookie, setRefreshCookie } from '../lib/cookies';
import { logger } from '../lib/logger';
import { sendMail } from '../lib/mailer';
import { signedOutEverywhereMail } from '../lib/mailTemplates';
import { notify } from '../lib/notify';
import { Session } from '../models';
import * as service from '../services/auth.service';
import type { LoginInput, LogoutInput, TwoFactorInput } from '../validators/auth';
import { type AuthEvent, clientCtx, recordAuth, signedInBody } from './authAudit';

export const login = async (req: Request, res: Response) => {
  const body = req.valid.body as LoginInput;
  const result = await service.login(body, clientCtx(req), readCookie(req, REFRESH_COOKIE));

  if (result.requires2fa) {
    res.json({ requires2fa: true, challengeId: result.challengeId });
    return;
  }

  setRefreshCookie(res, result.refreshToken, body.remember);
  await recordAuth(req, result.userRow, result.sessionId, result.auditMerchantId, [
    { action: 'auth.sign_in', summary: `${result.user.email} signed in`, meta: { deviceLabel: result.deviceLabel, remember: body.remember } },
  ]);
  res.json(signedInBody(result));
};

export const verifyTwoFactor = async (req: Request, res: Response) => {
  const body = req.valid.body as TwoFactorInput;
  const r = await service.verifyTwoFactor(body, clientCtx(req));
  setRefreshCookie(res, r.refreshToken, r.remember);

  const email = r.user.email;
  const events: AuthEvent[] = [
    { action: 'auth.sign_in', summary: `${email} signed in`, meta: { deviceLabel: r.deviceLabel, remember: r.remember } },
    {
      action: 'auth.2fa_passed',
      summary: `${email} passed the two-step check`,
      meta: { method: r.method, trustDevice: body.trustDevice, deviceLabel: r.deviceLabel },
    },
  ];
  if (r.newDevice) {
    events.push({
      action: 'auth.new_device',
      summary: `${email} signed in from a new device: ${r.deviceLabel}`,
      meta: { deviceLabel: r.deviceLabel, city: r.city },
    });
  }

  await recordAuth(req, r.userRow, r.sessionId, r.auditMerchantId, events, async () => {
    if (!r.newDevice) return;
    await notify(
      [r.user.id],
      'security.new_device',
      'New device signed in',
      `${r.deviceLabel}${r.city ? ` (${r.city})` : ''} just signed in to your account. If this wasn't you, change your password.`,
      '/settings/security',
    );
  });
  res.json(signedInBody(r));
};

export const refresh = async (req: Request, res: Response) => {
  const result = await service.refresh(readCookie(req, REFRESH_COOKIE), clientCtx(req));
  setRefreshCookie(res, result.refreshToken, result.remember);
  res.json({ accessToken: result.accessToken, user: result.user, memberships: result.memberships });
};

/** Works with an expired access token too: the session is found via the cookie. Always clears the cookie. */
export const logout = async (req: Request, res: Response) => {
  let sessionId: string | undefined;
  const [scheme, token] = (req.header('authorization') ?? '').split(' ');
  if (scheme?.toLowerCase() === 'bearer' && token) {
    try {
      sessionId = verifyAccessToken(token).sessionId;
    } catch {
      /* expired/invalid access token: the cookie is enough */
    }
  }

  const reason = ((req.valid.body ?? {}) as LogoutInput).reason ?? 'manual';
  const out = await service.logout({ refreshToken: readCookie(req, REFRESH_COOKIE), sessionId });
  clearRefreshCookie(res);
  if (out) {
    const summary =
      reason === 'idle'
        ? `${out.user.email} was signed out after 30 minutes of no activity`
        : `${out.user.email} signed out`;
    await recordAuth(req, out.user, out.sessionId, out.auditMerchantId, [
      { action: 'auth.sign_out', summary, meta: { deviceLabel: out.deviceLabel, reason } },
    ]);
  }
  res.status(204).end();
};

/** Sign out of all devices (avatar menu). Needs a valid access token. */
/** "7 Dec 2026, 2:32 pm IST" */
const whenText = (d: Date) =>
  `${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(d).replace(' at ', ', ')} IST`;

export const logoutAll = async (req: Request, res: Response) => {
  // The device that asked (the session document stays after it is revoked, but read it first anyway)
  const asking = await Session.findById(req.user.sessionId).select('deviceLabel');
  const out = await service.logoutAll(req.user.id);
  clearRefreshCookie(res);
  void sendMail(
    signedOutEverywhereMail(req.user.email, out.user?.name ?? 'there', whenText(new Date()), asking?.deviceLabel ?? 'Unknown device', `${primaryWebOrigin()}/forgot-password`),
  ).catch((err: Error) => logger.error({ err: err.message }, 'signed out everywhere mail failed'));
  await recordAuth(req, req.user, req.user.sessionId, out.auditMerchantId, [
    { action: 'auth.sign_out_all', summary: `${req.user.email} signed out on all devices`, meta: { sessionsEnded: out.ended } },
  ]);
  res.status(204).end();
};

export const me = async (req: Request, res: Response) => {
  res.json(await service.me(req.user.id));
};
