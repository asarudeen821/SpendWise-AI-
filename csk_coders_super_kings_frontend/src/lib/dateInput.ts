const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const pad = (n: number) => String(n).padStart(2, '0');

export type DayResult = { iso: string } | { problem: string };

/**
 * A date typed as 28/02/2027 (or 28-02-2027, or already 2027-02-28).
 * A day that does not exist gets a plain-words message with the nearest real one:
 * "31 February isn't a real date. Try 28 Feb 2027."
 */
export function readDayInput(text: string): DayResult {
  const s = text.trim();
  let d: number, m: number, y: number;
  let hit = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (hit) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s)))
    [d, m, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else return { problem: 'Write the date like 28/02/2027.' };
  if (m < 1 || m > 12) return { problem: `${m} isn't a month. Write the date like 28/02/2027.` };
  const last = daysIn(y, m);
  if (d < 1 || d > last) {
    const month = MONTHS[m - 1] ?? '';
    return { problem: `${d} ${month} isn't a real date. Try ${last} ${SHORT[m - 1]} ${y}.` };
  }
  return { iso: `${y}-${pad(m)}-${pad(d)}` };
}

/** "2027-02-28" → "28/02/2027", for showing a saved date in a text box. */
export function toDayInput(iso: string): string {
  const hit = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return hit ? `${hit[3]}/${hit[2]}/${hit[1]}` : '';
}
