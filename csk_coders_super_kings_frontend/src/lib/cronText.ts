/*
 * A report's cron in plain English: "Every Monday at 9:00", "On the 1st of each month at 9:00".
 * Only the shapes people pick in the New report dialog (and a few close cousins) are worded here;
 * anything else falls back to the server's own wording, then to the cron itself. Never throws.
 */

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 1 → "1st", 2 → "2nd", 11 → "11th", 23 → "23rd". */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10];
  return `${n}${suffix ?? 'th'}`;
}

/** "a, b and c" */
const joinAnd = (parts: string[]) =>
  parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

/** A whole number in [min, max], or null. */
function int(text: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= min && n <= max ? n : null;
}

export function describeSchedule(cron: string, fallback?: string | null): string {
  const raw = cron.trim();
  const parts = raw.split(/\s+/);
  const otherwise = fallback?.trim() || raw;
  if (parts.length !== 5) return otherwise;
  const [minute, hour, day, month, weekday] = parts as [string, string, string, string, string];

  const m = int(minute, 0, 59);
  const h = int(hour, 0, 23);
  if (m === null || h === null) return otherwise;
  const at = `at ${h}:${String(m).padStart(2, '0')}`;

  // Every day / one weekday
  if (day === '*' && month === '*') {
    if (weekday === '*') return `Every day ${at}`;
    const w = int(weekday, 0, 7);
    if (w !== null) return `Every ${DAYS[w % 7]} ${at}`;
    return otherwise;
  }

  // One day of the month, every month or in listed months
  const d = int(day, 1, 31);
  if (d === null || weekday !== '*') return otherwise;
  if (month === '*') return `On the ${ordinal(d)} of each month ${at}`;
  const months = month.split(',').map((x) => int(x, 1, 12));
  if (months.some((x) => x === null)) return otherwise;
  const names = (months as number[]).map((x) => MONTHS[x - 1]!);
  return `On the ${ordinal(d)} of ${joinAnd(names)} ${at}`;
}
