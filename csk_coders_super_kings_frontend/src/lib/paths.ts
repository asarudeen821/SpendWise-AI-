import { env } from './env';

// Every URL in the app. Never hard-code a path in a component.
export const paths = {
  login: '/login',
  verify: '/verify',
  signup: '/signup',
  forgotPassword: '/forgot-password',
  invite: '/invite/:token',
  /** The emailed invite link for one token. */
  invitePath: (token: string) => `/invite/${encodeURIComponent(token)}`,
  signedOut: '/signed-out',
  companies: '/companies',
  newCompany: '/companies/new',
  onboarding: '/onboarding',
  profile: '/profile',
  /** Where the API returns the browser after connecting Google or Microsoft (?linked= / ?error=). */
  profileOAuthReturn: '/settings/profile',
  help: '/help',
  platform: '/platform',
  terms: '/terms',
  privacy: '/privacy',
  company: '/m/:merchantSlug',
  overview: (slug: string) => `/m/${encodeURIComponent(slug)}/overview`,
  /** Ask SpendWise; with an id, that past conversation. */
  ask: (slug: string, conversationId?: string) =>
    `/m/${encodeURIComponent(slug)}/ask${conversationId ? `/${encodeURIComponent(conversationId)}` : ''}`,
  recommendations: (slug: string) => `/m/${encodeURIComponent(slug)}/recommendations`,
  /** A page inside a company, e.g. companyPage('acme', 'renewals?vendor=zoom'). Not encoded: may carry a query. */
  companyPage: (slug: string, page: string) => `/m/${encodeURIComponent(slug)}/${page}`,
  /** Contracts > Read a contract with AI; with a job id, that reading. */
  contractReader: (slug: string, jobId?: string) =>
    `/m/${encodeURIComponent(slug)}/contracts/read${jobId ? `?job=${encodeURIComponent(jobId)}` : ''}`,
  settings: (slug: string) => `/m/${encodeURIComponent(slug)}/settings`,
  signedOutExpired: '/signed-out?reason=expired',
} as const;

/** Router state on links to /help: the screen the user came from (sent with support tickets). */
export interface HelpLocationState {
  from?: string;
}

/** The page a /help visit came from, if the state holds a safe in-app path. */
export function helpCameFrom(state: unknown): string | null {
  const from = (state as HelpLocationState | null)?.from;
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')
    ? from.slice(0, 200)
    : null;
}

/** Message shown on /login when another screen sends the user back there. */
export type LoginNotice = 'expired';
export interface LoginLocationState {
  notice?: LoginNotice;
}

/** /login, keeping a safe ?next= so the user still ends up where they were going. */
export const loginPath = (next: string | null) =>
  next ? `/login?${new URLSearchParams({ next }).toString()}` : '/login';

/** /login with the email filled in, e.g. from "You already have an account. Sign in instead?" */
export const loginWithEmailPath = (email: string) =>
  `/login?${new URLSearchParams({ email }).toString()}`;

/** Where the API lives. Same origin; the dev server or MSW answers it. */
export const API_BASE = env.apiBase;
