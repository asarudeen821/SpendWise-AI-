import type { Request, Response } from 'express';
import { env } from '../config/env';
import { REFRESH_COOKIE_MAX_AGE_MS } from './auth';

export const REFRESH_COOKIE = 'sw_refresh';

// Secure by default. COOKIE_SECURE=false is a local-development escape hatch (see config/env.ts).
const secure = () => env.COOKIE_SECURE !== 'false';

// Only sent to /api/auth/* and never readable by page scripts.
// When COOKIE_SAMESITE=none (cross-origin deploys like separate *.vercel.app apps), browsers require Secure=true.
const sameSite = () => env.COOKIE_SAMESITE;
const base = () => ({
  httpOnly: true,
  secure: sameSite() === 'none' ? true : secure(),
  sameSite: sameSite(),
  path: '/api/auth',
});

/** remember=true -> persistent 7-day cookie; remember=false -> session cookie (gone when the browser closes). */
export function setRefreshCookie(res: Response, token: string, remember: boolean) {
  res.cookie(REFRESH_COOKIE, token, remember ? { ...base(), maxAge: REFRESH_COOKIE_MAX_AGE_MS } : base());
}

export const clearRefreshCookie = (res: Response) => res.clearCookie(REFRESH_COOKIE, base());

export const OAUTH_COOKIE = 'sw_oauth';

// Lax (not Strict): the provider redirects back with a top-level cross-site GET, which Strict would drop.
const oauthBase = () => ({ httpOnly: true, secure: secure(), sameSite: 'lax' as const, path: '/api/auth/oauth' });
export const setOAuthCookie = (res: Response, sealed: string) =>
  res.cookie(OAUTH_COOKIE, sealed, { ...oauthBase(), maxAge: 10 * 60 * 1000 });
export const clearOAuthCookie = (res: Response) => res.clearCookie(OAUTH_COOKIE, oauthBase());

export function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}
