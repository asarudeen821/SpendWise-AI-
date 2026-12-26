import type { Request, Response } from 'express';
import { env } from '../config/env';
import { OAUTH_COOKIE, clearOAuthCookie, readCookie, setOAuthCookie, setRefreshCookie } from '../lib/cookies';
import { AppError, notFound } from '../lib/errors';
import { logger } from '../lib/logger';
import { auditUser } from '../lib/userAudit';
import * as oauth from '../services/oauth.service';
import * as service from '../services/signup.service';
import type { OAuthStartInput, SignupInput, VerifyEmailInput } from '../validators/auth';
import { clientCtx, recordAuth, signedInBody } from './authAudit';

export const signup = async (req: Request, res: Response) => {
  res.status(201).json(await service.signup(req.valid.body as SignupInput));
};

export const resendCode = async (req: Request, res: Response) => {
  res.json(await service.resendCode((req.valid.body as { signupId: string }).signupId));
};

export const verifyEmail = async (req: Request, res: Response) => {
  const r = await service.verifyEmail(req.valid.body as VerifyEmailInput, clientCtx(req), req.requestId);
  setRefreshCookie(res, r.refreshToken, false);
  await recordAuth(req, r.userRow, r.sessionId, r.auditMerchantId, [
    { action: 'auth.sign_in', summary: `${r.user.email} signed in`, meta: { deviceLabel: r.deviceLabel, remember: false } },
  ]);
  res.status(201).json({ ...signedInBody(r), company: { id: r.merchant.id, slug: r.merchant.slug, name: r.merchant.name } });
};

// ---------------------------------------------------------------- Google / Microsoft

const providerOf = (req: Request): oauth.Provider => {
  const p = req.params.provider as oauth.Provider;
  if (!oauth.PROVIDERS.includes(p)) throw notFound('Unknown provider');
  return p;
};

const primaryWebOrigin = () => env.WEB_ORIGIN.split(',')[0]!.trim().replace(/\/+$/, '');

const webUrl = (path: string, error?: string) => {
  const url = new URL(path, primaryWebOrigin());
  if (error) url.searchParams.set('error', error);
  return url.toString();
};

const notConfigured = () => new AppError(404, 'PROVIDER_NOT_CONFIGURED', 'This sign-in method is not available');

/** GET /api/auth/oauth/:provider/start?companyName=&companySize=&country= -> 302 to the provider (sign-up). */
export const oauthStart = async (req: Request, res: Response) => {
  const started = await oauth.startOAuth(providerOf(req), { mode: 'signup', signup: req.valid.query as OAuthStartInput });
  if (!started) throw notConfigured();
  setOAuthCookie(res, started.cookie);
  res.redirect(302, started.url);
};

/** GET /api/auth/oauth/:provider/signin -> 302 to the provider (sign in with a linked account). */
export const oauthSignin = async (req: Request, res: Response) => {
  const started = await oauth.startOAuth(providerOf(req), { mode: 'signin' });
  if (!started) {
    res.redirect(302, webUrl('/login', 'provider_not_configured'));
    return;
  }
  setOAuthCookie(res, started.cookie);
  res.redirect(302, started.url);
};

/**
 * GET /api/auth/oauth/:provider/link?ticket= -> 302 to the provider. The ticket comes from
 * POST /api/profile/providers/:provider/connect (a Bearer-authenticated call) and lasts one minute.
 */
export const oauthLinkStart = async (req: Request, res: Response) => {
  const provider = providerOf(req);
  try {
    const { userId, sessionId } = await oauth.openLinkTicket(provider, typeof req.query.ticket === 'string' ? req.query.ticket : undefined);
    const started = await oauth.startOAuth(provider, { mode: 'link', userId, sessionId });
    if (!started) throw new oauth.OAuthError('provider_not_configured');
    setOAuthCookie(res, started.cookie);
    res.redirect(302, started.url);
  } catch (err) {
    const code = err instanceof oauth.OAuthError ? err.code : 'oauth_failed';
    if (!(err instanceof oauth.OAuthError)) logger.error({ err: (err as Error).message, requestId: req.requestId }, 'oauth link start failed');
    res.redirect(302, webUrl('/settings/profile', code));
  }
};

const ERROR_PAGE = { signup: '/signup', signin: '/login', link: '/settings/profile' } as const;

/**
 * GET /api/auth/oauth/:provider/callback. A browser lands here, so every outcome is a redirect to the
 * web app:
 * - new account: /onboarding with the refresh cookie set (the app then calls POST /api/auth/refresh)
 * - signed in with a linked account: / with the refresh cookie set
 * - linked account with 2FA on: /login/2fa?challenge=<id> (finished by POST /api/auth/2fa/verify)
 * - account linked from the profile screen: /settings/profile?linked=<provider>
 * - failure: /signup, /login or /settings/profile with ?error=<code>
 */
export const oauthCallback = async (req: Request, res: Response) => {
  const provider = providerOf(req);
  const cookie = readCookie(req, OAUTH_COOKIE);
  const mode = oauth.flowModeOf(cookie);
  const query = Object.fromEntries(
    Object.entries(req.query).map(([k, v]) => [k, typeof v === 'string' ? v : undefined]),
  );
  try {
    const r = await oauth.completeOAuth(provider, cookie, query, clientCtx(req), req.requestId);
    clearOAuthCookie(res);

    if (r.kind === 'linked') {
      req.user = { id: r.user.id, email: r.user.email, isPlatformAdmin: r.user.isPlatformAdmin, sessionId: '' };
      await auditUser(req, {
        action: 'auth.provider_linked',
        summary: `${r.user.email} linked a ${PROVIDER_NAME[provider]} account`,
        meta: { provider },
      });
      const url = new URL('/settings/profile', primaryWebOrigin());
      url.searchParams.set('linked', provider);
      return res.redirect(302, url.toString());
    }

    if (r.kind === 'challenge') {
      const url = new URL('/verify', primaryWebOrigin());
      url.searchParams.set('challenge', r.challengeId);
      return res.redirect(302, url.toString());
    }

    setRefreshCookie(res, r.refreshToken, false);
    await recordAuth(req, r.userRow, r.sessionId, r.auditMerchantId, [
      { action: 'auth.sign_in', summary: `${r.user.email} signed in with ${provider}`, meta: { deviceLabel: r.deviceLabel, provider } },
    ]);
    res.redirect(302, webUrl(r.created ? '/onboarding' : '/'));
  } catch (err) {
    clearOAuthCookie(res);
    let code = 'oauth_failed';
    if (err instanceof oauth.OAuthError) code = err.code;
    else if (err instanceof AppError && err.code === 'ACCOUNT_EXISTS') code = 'account_exists';
    else logger.error({ err: (err as Error).message, requestId: req.requestId }, 'oauth callback failed');
    res.redirect(302, webUrl(ERROR_PAGE[mode], code));
  }
};

const PROVIDER_NAME: Record<oauth.Provider, string> = { google: 'Google', microsoft: 'Microsoft' };
