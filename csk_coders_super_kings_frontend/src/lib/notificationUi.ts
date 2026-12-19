import type { AppNotification, NotificationCategory } from '@/api/dashboard';
import type { NotificationFilter } from '@/api/notifications';

export const CATEGORY_LABEL: Record<NotificationCategory, string> = {
  approvals: 'Approvals',
  renewals: 'Renewals',
  savings: 'Savings',
  system: 'System',
};

/** The coloured dot in front of a row. */
export const CATEGORY_DOT: Record<NotificationCategory, string> = {
  approvals: 'bg-primary',
  renewals: 'bg-warning',
  savings: 'bg-success',
  system: 'bg-slate-400',
};

export const FILTER_CHIPS: { id: NotificationFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'renewals', label: 'Renewals' },
  { id: 'savings', label: 'Savings' },
  { id: 'system', label: 'System' },
];

export const isFilter = (v: string | null): v is NotificationFilter =>
  FILTER_CHIPS.some((c) => c.id === v);

/** The button on a row when the server does not name one. */
export const defaultAction = (category: NotificationCategory): string =>
  category === 'renewals'
    ? 'Decide'
    : category === 'approvals'
      ? 'Review'
      : category === 'savings'
        ? 'View'
        : 'Open';

/** The company's time zone when it hasn't loaded yet (and the server's default). */
export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

const formatters = new Map<string, Intl.DateTimeFormat>();
/** One Intl formatter per locale, options and time zone, made once. */
function formatter(locale: string, options: Intl.DateTimeFormatOptions, timeZone: string) {
  const key = `${locale}|${JSON.stringify(options)}|${timeZone}`;
  let f = formatters.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat(locale, { ...options, timeZone });
    } catch {
      // A time zone this browser doesn't know: fall back to the server's default
      f = new Intl.DateTimeFormat(locale, { ...options, timeZone: DEFAULT_TIME_ZONE });
    }
    formatters.set(key, f);
  }
  return f;
}

const DAY = 86_400_000;
/** Midnight of the calendar day the moment falls on in the company's time zone, as a UTC number. */
const dayIn = (d: Date, timeZone: string) =>
  Date.parse(
    `${formatter('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }, timeZone).format(d)}T00:00:00Z`,
  );
const daysAgo = (value: string, now: Date, timeZone: string) =>
  Math.round((dayIn(now, timeZone) - dayIn(new Date(value), timeZone)) / DAY);

export type GroupTitle = 'Today' | 'Yesterday' | 'Earlier this week' | 'Earlier';

/** Today, Yesterday… counted in the company's time zone, not the browser's. */
export function groupOf(
  value: string,
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): GroupTitle {
  const n = daysAgo(value, now, timeZone);
  return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : n < 7 ? 'Earlier this week' : 'Earlier';
}

/** Rows keep their order and are cut into groups wherever the day-group changes. */
export function groupNotifications(
  items: AppNotification[],
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
) {
  const groups: { title: GroupTitle; items: AppNotification[] }[] = [];
  for (const n of items) {
    const title = groupOf(n.createdAt, now, timeZone);
    const last = groups[groups.length - 1];
    if (last && last.title === title) last.items.push(n);
    else groups.push({ title, items: [n] });
  }
  return groups;
}

/** "2:40 pm" today and yesterday, "Mon" within the week, "5 Dec" before that, all in the company's time zone. */
export function formatWhen(
  value: string,
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): string {
  const n = daysAgo(value, now, timeZone);
  const d = new Date(value);
  if (n <= 1)
    return formatter('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }, timeZone)
      .format(d)
      .replace(/\s?(AM|PM)/, (_, ap: string) => ` ${ap.toLowerCase()}`);
  return n < 7
    ? formatter('en-GB', { weekday: 'short' }, timeZone).format(d)
    : formatter('en-GB', { day: 'numeric', month: 'short' }, timeZone).format(d);
}
