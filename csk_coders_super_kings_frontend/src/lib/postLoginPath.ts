import type { LoginResponse, Membership } from '@/api/auth';
import { paths } from './paths';

/**
 * Only same-site paths are allowed in ?next=, so a crafted link
 * can't send someone to another site after they sign in.
 */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/')) return null;
  if (next.startsWith('//') || next.startsWith('/\\')) return null;
  return next;
}

/** Where a signed-in user belongs when nothing more specific was asked for. */
export function homePath(memberships: Membership[], lastCompanySlug: string | null): string {
  const last = memberships.find((m) => m.slug === lastCompanySlug);
  if (last) return paths.overview(last.slug);

  const [first, second] = memberships;
  if (!first) return paths.onboarding;
  if (!second) return paths.overview(first.slug);
  return paths.companies;
}

/**
 * Where a user who has just signed in goes: a safe ?next= first,
 * then by number of companies. Shared by Sign in and the 2-step check.
 */
export function landingPath(memberships: Membership[], next: string | null): string {
  const safe = safeNext(next);
  if (safe) return safe;

  const [first, second] = memberships;
  if (!first) return paths.onboarding;
  if (!second) return paths.overview(first.slug);
  return paths.companies;
}

/**
 * Where to go right after POST /auth/login succeeds:
 * 2FA → /verify, then a safe ?next=, then by number of companies.
 */
export function postLoginPath(res: LoginResponse, next: string | null): string {
  const safe = safeNext(next);

  if (res.requires2fa) {
    const query = new URLSearchParams({ c: res.challengeId });
    if (safe) query.set('next', safe);
    return `${paths.verify}?${query.toString()}`;
  }

  return landingPath(res.memberships, safe);
}
