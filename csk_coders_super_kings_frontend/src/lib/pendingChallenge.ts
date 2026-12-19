/**
 * Sign in → /verify hand-over. The 2FA response only has a challengeId, so Sign in
 * saves the email and ?next= here to show "for dev@consultant.app" on /verify.
 * sessionStorage: survives a reload in the same tab, gone when the tab closes.
 */
export interface PendingChallenge {
  challengeId: string;
  email: string;
  next: string | null;
}

const KEY = 'spendwise.pendingChallenge';

export function savePendingChallenge(challenge: PendingChallenge): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(challenge));
  } catch {
    /* storage unavailable: /verify falls back to "your account" */
  }
}

/** The saved challenge, only if it is the one in the URL. */
export function readPendingChallenge(challengeId: string): PendingChallenge | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<PendingChallenge>;
    if (saved.challengeId !== challengeId || typeof saved.email !== 'string') return null;
    return {
      challengeId: saved.challengeId,
      email: saved.email,
      next: typeof saved.next === 'string' ? saved.next : null,
    };
  } catch {
    return null;
  }
}

export function clearPendingChallenge(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
