/** Signed out after 30 minutes without input; the warning appears at 28. */
export const IDLE_WARNING_MS = 28 * 60 * 1000;
export const IDLE_LIMIT_MS = 30 * 60 * 1000;

export const formatCountdown = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
