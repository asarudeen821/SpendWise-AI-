import { env } from '../../config/env';
import { fullDate } from '../people/people.service';
import type { RenewalItem } from './renewals.service';

/*
 * Calendar files (RFC 5545), written by hand: one all-day event on the notice date with a reminder 2 days before.
 * Lines end in CRLF and are folded at 75 octets; text is escaped.
 */

const CRLF = '\r\n';

/** Escape TEXT values: backslash, semicolon, comma and new lines. */
export const escapeText = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Fold a content line at 75 octets (never inside a UTF-8 character); continuation lines start with a space. */
export function fold(line: string): string {
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, 'utf8');
    const limit = out.length === 0 ? 75 : 74; // continuation lines lose one octet to the leading space
    if (bytes + size > limit) {
      out.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join(`${CRLF} `);
}

const basicDate = (iso: string) => iso.replace(/-/g, '');
const nextDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

function event(item: RenewalItem, slug: string, now: Date): string[] {
  const link = `${env.WEB_ORIGIN}/m/${slug}/renewals?app=${item.id}`;
  const usage = item.usePct === null ? '' : ` · ${item.usePct}% of seats used`;
  const description = [
    `${item.app} renews on ${fullDate(item.renewalDate)} and costs ${item.yearlyCost.formatted} a year${usage}.`,
    `Today is the last day to change or cancel it.`,
    `Suggested: ${item.suggestion.label}. ${item.suggestion.reason}`,
    `Decide in SpendWise: ${link}`,
  ].join('\n');
  return [
    'BEGIN:VEVENT',
    `UID:renewal-${item.id}-${item.renewalDate}@spendwise.ai`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART;VALUE=DATE:${basicDate(item.noticeDate)}`,
    `DTEND;VALUE=DATE:${basicDate(nextDay(item.noticeDate))}`,
    `SUMMARY:${escapeText(`Notice date: ${item.app} renews ${fullDate(item.renewalDate)}`)}`,
    `DESCRIPTION:${escapeText(description)}`,
    `URL:${link}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:-P2D',
    `DESCRIPTION:${escapeText(`${item.app}: notice date in 2 days`)}`,
    'END:VALARM',
    'END:VEVENT',
  ];
}

/** One calendar holding an event for each renewal's notice date. */
export function icsFor(items: RenewalItem[], slug: string, now = new Date()): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SpendWise AI//Renewals//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...items.flatMap((i) => event(i, slug, now)),
    'END:VCALENDAR',
  ];
  return lines.map(fold).join(CRLF) + CRLF;
}

/** "zoom-business-notice.ics" */
export const icsFileName = (app: string) =>
  `${app.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'renewal'}-notice.ics`;
