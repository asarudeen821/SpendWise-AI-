/** 0.06 -> "+6%", -0.12 -> "-12%", 0 -> "0%", null -> "—". */
export function formatChange(change: number | null): string {
  if (change === null) return '—';
  const pct = Math.round(change * 100);
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

/** Spending more is the warning colour, spending less the success colour. */
export function changeTone(change: number | null): string {
  const pct = change === null ? 0 : Math.round(change * 100);
  if (pct > 0) return 'text-warning';
  if (pct < 0) return 'text-success';
  return 'text-muted-foreground';
}

/** Whole days from today to a date-only string. */
export function daysUntil(iso: string): number {
  const target = new Date(`${iso}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

export const pct = (share: number) => `${Math.round(share * 100)}%`;

/** A failed request's message in plain words. */
export const failureText = (err: unknown, fallback = 'Something went wrong. Please try again.') =>
  err instanceof Error && err.message ? err.message : fallback;
