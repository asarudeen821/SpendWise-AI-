import { env } from '@/lib/env';

export type SignedOutReason = 'manual' | 'all' | 'expired';

/** Anything unknown or missing counts as a normal sign out. */
export function parseReason(value: string | null): SignedOutReason {
  return value === 'all' || value === 'expired' ? value : 'manual';
}

export const signedOutPath = (reason: SignedOutReason, next?: string | null) => {
  const query = new URLSearchParams({ reason });
  if (next) query.set('next', next);
  return `/signed-out?${query.toString()}`;
};

const DRAFT_KEY = 'spendwise.draftNoteRef';

/** Reference of a note saved as a draft when the session ended, e.g. "APR-1042". */
export function getDraftRef(): string | null {
  try {
    const stored = localStorage.getItem(DRAFT_KEY);
    if (stored) return stored;
  } catch {
    /* storage unavailable */
  }
  // Dev builds show the design board's sample so reviewers can see the note
  return env.isDev ? 'APR-1042' : null;
}

export function saveDraftRef(ref: string): void {
  try {
    localStorage.setItem(DRAFT_KEY, ref);
  } catch {
    /* storage unavailable: the note just isn't mentioned */
  }
}
