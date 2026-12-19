const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

export type DayResult = { iso: string } | { problem: string };

const ALL_MONTHS: Record<string, number> = Object.fromEntries([
  ...MONTHS.map((n, i) => [n.toLowerCase(), i + 1]),
  ...SHORT.map((n, i) => [n.toLowerCase(), i + 1]),
]);

/**
 * A date as typed by a person (28/02/2027, 28-02-2027, 28 Feb 2027) or as sent by the web app (2027-02-28).
 * A day that does not exist gets a plain-words message with the nearest real one:
 * "31 February isn't a real date. Try 28 Feb 2027."
 */
export function readDayInput(text: string): DayResult {
  const s = text.trim();
  let d: number, m: number, y: number;
  let hit = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (hit) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s))) [d, m, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(s)) && ALL_MONTHS[hit[2]!.toLowerCase()]) {
    [d, m, y] = [Number(hit[1]), ALL_MONTHS[hit[2]!.toLowerCase()]!, Number(hit[3])];
  }
  else return { problem: 'Write the date like 28/02/2027.' };
  if (m < 1 || m > 12) return { problem: `${m} isn't a month. Write the date like 28/02/2027.` };
  const last = daysIn(y, m);
  if (d < 1 || d > last) return { problem: `${d} ${MONTHS[m - 1]} isn't a real date. Try ${last} ${SHORT[m - 1]} ${y}.` };
  return { iso: `${y}-${pad(m)}-${pad(d)}` };
}

/** 2026-12-07 → "7 Dec 2026" */
export function longDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${SHORT[(m ?? 1) - 1]} ${y}`;
}

/** The ISO day `days` before (negative: after) another. */
export function shiftDay(iso: string, days: number): string {
  const t = Date.parse(`${iso}T00:00:00Z`) - days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
