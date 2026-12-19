/**
 * 5-field cron ("minute hour day-of-month month day-of-week"), read in India time (UTC+5:30, no daylight saving),
 * the same time zone the worker schedules its jobs in. Supports *, numbers, a-b ranges, lists and /steps.
 * Used to check a schedule when it is saved and to work out when it next runs.
 */
const IST_OFFSET_MS = 330 * 60 * 1000;

const FIELDS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 },
  { name: 'day of week', min: 0, max: 7 }, // 0 and 7 are both Sunday
] as const;

export interface CronSpec {
  minutes: number[];
  hours: number[];
  days: Set<number>;
  months: Set<number>;
  weekdays: Set<number>;
  /** Standard cron: when both day fields are restricted, a day matches if either does. */
  anyDay: boolean;
  anyWeekday: boolean;
}

export class CronError extends Error {}

function parseField(text: string, f: (typeof FIELDS)[number]): number[] {
  const out = new Set<number>();
  for (const part of text.split(',')) {
    const m = /^(\*|\d{1,2}(?:-\d{1,2})?)(?:\/(\d{1,2}))?$/.exec(part);
    if (!m) throw new CronError(`The ${f.name} "${part}" is not understood`);
    const step = m[2] ? Number(m[2]) : 1;
    if (step < 1) throw new CronError(`The ${f.name} step must be 1 or more`);
    let from: number = f.min;
    let to: number = f.max;
    if (m[1] !== '*') {
      const [a, b] = m[1].split('-').map(Number);
      from = a;
      to = b ?? (m[2] ? f.max : a);
    }
    if (from < f.min || to > f.max || from > to) {
      throw new CronError(`The ${f.name} must be between ${f.min} and ${f.max}`);
    }
    for (let v = from; v <= to; v += step) out.add(v);
  }
  return [...out].sort((x, y) => x - y);
}

export function parseCron(expr: string): CronSpec {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) throw new CronError('Use 5 parts: minute hour day-of-month month day-of-week (e.g. "0 9 1 * *")');
  const [mi, h, d, mo, w] = parts.map((p, i) => parseField(p, FIELDS[i]));
  return {
    minutes: mi,
    hours: h,
    days: new Set(d),
    months: new Set(mo),
    weekdays: new Set(w.map((x) => x % 7)),
    anyDay: parts[2] === '*',
    anyWeekday: parts[4] === '*',
  };
}

/** The error message, or null when the expression is a valid schedule. */
export function cronProblem(expr: string): string | null {
  try {
    const spec = parseCron(expr);
    return nextRun(spec, new Date()) ? null : 'This schedule never runs';
  } catch (e) {
    return e instanceof CronError ? e.message : 'This schedule is not understood';
  }
}

function dayMatches(spec: CronSpec, day: number, weekday: number) {
  const byDay = spec.days.has(day);
  const byWeekday = spec.weekdays.has(weekday);
  if (spec.anyDay && spec.anyWeekday) return true;
  if (spec.anyDay) return byWeekday;
  if (spec.anyWeekday) return byDay;
  return byDay || byWeekday;
}

/** The first time strictly after `after` that the schedule runs (searches 5 years ahead), or null. */
export function nextRun(specOrExpr: CronSpec | string, after: Date): Date | null {
  const spec = typeof specOrExpr === 'string' ? parseCron(specOrExpr) : specOrExpr;
  // Work in India wall-clock time, kept in a Date's UTC fields
  const start = new Date(after.getTime() + IST_OFFSET_MS + 60_000);
  start.setUTCSeconds(0, 0);
  const day = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  for (let i = 0; i < 366 * 5; i++, day.setUTCDate(day.getUTCDate() + 1)) {
    if (!spec.months.has(day.getUTCMonth() + 1) || !dayMatches(spec, day.getUTCDate(), day.getUTCDay())) continue;
    const firstDay = i === 0;
    for (const h of spec.hours) {
      if (firstDay && h < start.getUTCHours()) continue;
      for (const m of spec.minutes) {
        if (firstDay && h === start.getUTCHours() && m < start.getUTCMinutes()) continue;
        return new Date(day.getTime() + (h * 60 + m) * 60_000 - IST_OFFSET_MS);
      }
    }
  }
  return null;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
const clock = (h: number, m: number) => `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;

/** "Every Monday, 9 am", "1st of every month, 9 am", or the expression itself when it is less common. */
export function describeCron(expr: string): string {
  let spec: CronSpec;
  try {
    spec = parseCron(expr);
  } catch {
    return expr;
  }
  if (spec.minutes.length !== 1 || spec.hours.length !== 1) return `On schedule "${expr}"`;
  const at = clock(spec.hours[0], spec.minutes[0]);
  const allMonths = spec.months.size === 12;
  if (spec.anyDay && spec.anyWeekday && allMonths) return `Every day, ${at}`;
  if (spec.anyDay && allMonths && spec.weekdays.size === 1) return `Every ${DAY_NAMES[[...spec.weekdays][0]]}, ${at}`;
  if (spec.anyWeekday && spec.days.size === 1) {
    const d = ordinal([...spec.days][0]);
    if (allMonths) return `${d} of every month, ${at}`;
    const months = [...spec.months];
    if (months.length === 4 && months.every((x, i) => i === 0 || x - months[i - 1] === 3)) return `${d} of every quarter, ${at}`;
  }
  return `On schedule "${expr}"`;
}
