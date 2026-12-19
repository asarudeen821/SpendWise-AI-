import type { RenewalItem, RenewalStatus } from '@/api/renewals';
import { formatDayMonth } from '@/lib/formatDate';

/** Statuses where nothing is left to decide: no red countdown, no suggestion line. */
export const SETTLED: RenewalStatus[] = ['RENEWING_AS_IS', 'CHANGING', 'CANCELLING'];
/** Statuses that are waiting on an approval: the button is "See progress". */
export const IN_APPROVAL: RenewalStatus[] = ['BEING_APPROVED', 'CHANGING', 'CANCELLING'];

/** The notice column: "30 Nov · passed", "Today, 3 Dec", "Tomorrow, 4 Dec", "7 Dec · in 4 days". */
export function noticeText(item: RenewalItem): string {
  const day = formatDayMonth(item.noticeDate);
  if (item.noticePassed) return `${day} · passed`;
  if (item.daysToNotice === 0) return `Today, ${day}`;
  if (item.daysToNotice === 1) return `Tomorrow, ${day}`;
  return `${day} · in ${item.daysToNotice} days`;
}

/** Red when the notice date has passed or is under 7 days away, unless it is already settled. */
export const noticeUrgent = (item: RenewalItem) =>
  !SETTLED.includes(item.status) && (item.noticePassed || item.daysToNotice < 7);

export type PillTone = 'rose' | 'amber' | 'emerald' | 'neutral';
export const STATUS_TONE: Record<RenewalStatus, PillTone> = {
  NEEDS_DECISION: 'rose',
  BEING_APPROVED: 'amber',
  RENEWING_AS_IS: 'emerald',
  CHANGING: 'emerald',
  CANCELLING: 'emerald',
  AUTO_RENEWS: 'neutral',
  UPCOMING: 'neutral',
};

export const CHOICE_LABEL = { RENEW: 'Renew as is', CHANGE: 'Change', CANCEL: 'Cancel' } as const;

/** "₹6.4 L a year · 41% of seats used · Arun K." */
export function costLine(item: RenewalItem, money: (v: number) => string): string {
  return [
    `${money(item.yearlyCost.value)} a year`,
    item.usePct === null ? null : `${item.usePct}% of seats used`,
    item.owner?.name ?? null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** "Suggested: Renew with fewer seats (17)" */
export const suggestionText = (item: RenewalItem) =>
  `Suggested: ${item.suggestion.label}${item.suggestion.seats ? ` (${item.suggestion.seats.toLocaleString('en-IN')})` : ''}`;

/** Only show the supplier when the app's name doesn't already say it. */
export const vendorNote = (item: RenewalItem) =>
  item.vendor && !item.app.toLowerCase().includes(item.vendor.toLowerCase()) ? item.vendor : null;
