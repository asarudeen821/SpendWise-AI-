import type { CountryCode, CurrencyCode } from '@/lib/companyOptions';
import { env } from '@/lib/env';
import { api } from './api';
import { normalizeSession } from './normalize';
import type { Avatar } from './profile';

export type Role =
  'OWNER' | 'ADMIN' | 'APP_OWNER' | 'FINANCE' | 'PROCUREMENT' | 'VIEWER' | 'PLATFORM_ADMIN';

export interface Membership {
  companyId: string;
  slug: string;
  name: string;
  logoUrl?: string;
  role: Role;
}

export interface User {
  id: string;
  name: string;
  email: string;
  /** The real backend sends it; the top bar falls back to initials of the name without it. */
  avatar?: Avatar;
  /** SpendWise staff: may open the staff console at /platform. Sent by /api/me. */
  isPlatformAdmin?: boolean;
}

export interface LoginRequest {
  email: string;
  password: string;
  remember: boolean;
}

export type LoginResponse =
  | { requires2fa: true; challengeId: string }
  | { requires2fa?: false; accessToken: string; user: User; memberships: Membership[] };

export interface SessionResponse {
  accessToken: string;
  user: User;
  memberships: Membership[];
}

/** Error codes the auth endpoints return in { code }. */
export const AUTH_ERROR = {
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  TOO_MANY_ATTEMPTS: 'TOO_MANY_ATTEMPTS',
  INVALID_CODE: 'INVALID_CODE',
  CHALLENGE_EXPIRED: 'CHALLENGE_EXPIRED',
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  /** What the real backend calls it. */
  ACCOUNT_EXISTS: 'ACCOUNT_EXISTS',
  SIGNUP_EXPIRED: 'SIGNUP_EXPIRED',
  RESET_TOKEN_INVALID: 'RESET_TOKEN_INVALID',
  /** What the real backend calls it (HTTP 422). */
  RESET_LINK_INVALID: 'RESET_LINK_INVALID',
} as const;

/** Sign up, both steps in one request. The server then emails a 6-digit code. */
export interface SignUpRequest {
  fullName: string;
  email: string;
  password: string;
  companyName: string;
  country: CountryCode;
  currency: CurrencyCode;
  acceptTerms: true;
}

export interface SignUpResponse {
  signupId: string;
  email: string;
  /** Seconds before "Resend code" can be used. */
  resendAfterSec: number;
}

export interface VerifyEmailRequest {
  signupId: string;
  code: string;
}

/** Two-step check: either the 6-digit app code or one backup code, never both. */
export type Verify2faRequest = { challengeId: string; trustDevice: boolean } & (
  { code: string; backupCode?: never } | { backupCode: string; code?: never }
);

export const login = async (body: LoginRequest): Promise<LoginResponse> => {
  const res = await api<LoginResponse>('/auth/login', {
    method: 'POST',
    body,
    skipAuthRetry: true,
  });
  return res.requires2fa ? res : normalizeSession(res);
};

/** Same response as a signed-in login: tokens + memberships. */
export const verify2fa = async (body: Verify2faRequest) =>
  normalizeSession(
    await api<SessionResponse>('/auth/2fa/verify', { method: 'POST', body, skipAuthRetry: true }),
  );

/** Seconds before "Resend code" works, when the server doesn't say. */
const DEFAULT_RESEND_AFTER_SEC = 30;

/**
 * Code emailed → { signupId }. 409 (EMAIL_TAKEN / ACCOUNT_EXISTS) when the email already has an account.
 * The real backend answers { signupId, personalEmail }; the mock also sends email and resendAfterSec.
 */
export const signUp = async (body: SignUpRequest): Promise<SignUpResponse> => {
  const res = await api<Partial<SignUpResponse> & { signupId: string }>('/auth/signup', {
    method: 'POST',
    body,
    skipAuthRetry: true,
  });
  return {
    signupId: res.signupId,
    email: res.email ?? body.email,
    resendAfterSec: res.resendAfterSec ?? DEFAULT_RESEND_AFTER_SEC,
  };
};

/** Creates the user and their company (as OWNER) and signs them in. */
export const verifyEmail = async (body: VerifyEmailRequest) =>
  normalizeSession(
    await api<SessionResponse>('/auth/verify-email', {
      method: 'POST',
      body,
      skipAuthRetry: true,
    }),
  );

export const resendEmailCode = (body: { signupId: string }) =>
  api<Pick<SignUpResponse, 'resendAfterSec'>>('/auth/verify-email/resend', {
    method: 'POST',
    body,
    skipAuthRetry: true,
  });

/** Restores the session after a reload. Like sign-in, it maps the backend's merchantId to companyId. */
/** Same mapping as login: the backend's merchantId becomes companyId, or no company header is ever sent. */
export const refresh = async () =>
  normalizeSession(
    await api<SessionResponse>('/auth/refresh', { method: 'POST', skipAuthRetry: true }),
  );

export const logout = () => api<void>('/auth/logout', { method: 'POST', skipAuthRetry: true });

export const logoutAllDevices = () => api<void>('/auth/logout-all', { method: 'POST' });

/** Always answers 200, whether or not the email has an account. Never reveals which. */
export const forgotPassword = (body: { email: string }) =>
  api<void>('/auth/forgot', { method: 'POST', body, skipAuthRetry: true });

/** 410 RESET_TOKEN_INVALID when the link is wrong, used or older than 30 minutes. */
export const resetPassword = (body: { token: string; password: string }) =>
  api<void>('/auth/reset', { method: 'POST', body, skipAuthRetry: true });

/** SSO is a full-page redirect handled by the server. */
export const ssoStartUrl = (provider: 'google' | 'microsoft', next: string | null) => {
  const base = env.apiBase.replace(/\/+$/, '');
  const query = next ? `?${new URLSearchParams({ next }).toString()}` : '';
  return `${base}/auth/oauth/${provider}/signin${query}`;
};
