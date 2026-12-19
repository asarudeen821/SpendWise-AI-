/**
 * After a provider answers 429 (rate limited), it is skipped until the wait it asked for, so every call
 * doesn't spend a round trip finding out again (the free tiers allow a few calls a minute, and Gemini's
 * flash model only 20 a day). Shared by lib/ai and Ask SpendWise. In memory: one API process (PM2 runs one).
 */

export type CoolingProvider = 'gemini' | 'groq';

/** Used when the provider doesn't say how long to wait. */
export const DEFAULT_COOLDOWN_MS = 60_000;
/** Never wait longer than this before trying again (a daily limit can say "in 4 hours"). */
export const MAX_COOLDOWN_MS = 15 * 60_000;

const until = new Map<CoolingProvider, number>();

export function coolDown(provider: CoolingProvider, ms: number = DEFAULT_COOLDOWN_MS, now = Date.now()) {
  const wait = Math.min(Math.max(ms, 1_000), MAX_COOLDOWN_MS);
  until.set(provider, Math.max(until.get(provider) ?? 0, now + wait));
}

export function isCooling(provider: CoolingProvider, now = Date.now()): boolean {
  return (until.get(provider) ?? 0) > now;
}

/** Tests only. */
export function clearCooldowns() {
  until.clear();
}

/**
 * How long the provider asked us to wait, from a 429: the Retry-After header (Groq; seconds) or Gemini's
 * `"retryDelay": "55s"` in the body. undefined when neither says.
 */
export function retryAfterMs(headers: Headers | null | undefined, body: string): number | undefined {
  const header = Number(headers?.get('retry-after'));
  if (Number.isFinite(header) && header > 0) return header * 1000;
  const m = body.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  return m ? Number(m[1]) * 1000 : undefined;
}
