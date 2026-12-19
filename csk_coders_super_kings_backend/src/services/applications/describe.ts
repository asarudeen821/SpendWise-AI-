import type { ApplicationStatus, FlagAction } from '../../models/Application';
import { entryFor } from './dictionary';

/** What a list row knows, for the "How we found it" and "What to do" texts. */
export interface RowFacts {
  name: string;
  status: ApplicationStatus;
  foundBy: string[];
  subscriptions: number;
  seatsUsed: number;
  seatsPurchased: number;
  ssoPeople: number;
  ssoProvider: string | null;
  cardPayments: number;
  expensePeople: number;
  reviewRequestedAt: Date | null;
  flagAction: FlagAction | null;
  alternativeName: string | null;
  alternativeApproved: boolean;
}

const people = (n: number) => `${n.toLocaleString('en-IN')} ${n === 1 ? 'person' : 'people'}`;

/** "28 Nov" (India time, as the rest of the product). */
export const dayMonth = (d: Date) =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/** "Procurement contract", "Google sign-in (37 people)", "Company card, 14 payments", "Expense claims, 9 people". */
export function foundVia(f: RowFacts): string {
  if (f.status === 'APPROVED' && f.foundBy.includes('PROCUREMENT')) return 'Procurement contract';
  if (f.ssoPeople > 0) return `${f.ssoProvider === 'microsoft' ? 'Microsoft' : 'Google'} sign-in (${people(f.ssoPeople)})`;
  if (f.cardPayments > 0) return `Company card, ${f.cardPayments} ${f.cardPayments === 1 ? 'payment' : 'payments'}`;
  if (f.expensePeople > 0) return `Expense claims, ${people(f.expensePeople)}`;
  if (f.foundBy.includes('BROWSER')) return 'Browser extension';
  if (f.foundBy.includes('PROCUREMENT')) return 'Procurement contract';
  return 'Added by hand';
}

/** The "What to do" sentence. Buttons are chosen by the screen from status and alternative. */
export function advice(f: RowFacts): string {
  const entry = entryFor(f.name);
  switch (f.status) {
    case 'BLOCKED':
      return f.flagAction === 'REPLACE' && f.alternativeName
        ? `Moving people to ${entry?.moveTo ?? f.alternativeName}.`
        : 'Blocked. People who used it were told to stop.';
    case 'UNDER_REVIEW':
      return f.reviewRequestedAt ? `Owner asked for approval on ${dayMonth(f.reviewRequestedAt)}.` : 'Waiting for an owner to decide.';
    case 'NOT_APPROVED':
      if (f.alternativeName && f.alternativeApproved) {
        return entry?.overlapLabel
          ? `Overlaps with ${entry.overlapLabel}.`
          : `Overlaps with ${f.alternativeName}, which you pay for.`;
      }
      return entry?.note ?? 'No approved alternative.';
    case 'APPROVED': {
      if (f.subscriptions > 1) return `${f.subscriptions} plans bought by different teams.`;
      if (f.alternativeName) return `Same job as ${f.alternativeName}.`;
      if (f.seatsPurchased > 0) {
        const unused = Math.round(((f.seatsPurchased - f.seatsUsed) / f.seatsPurchased) * 100);
        if (unused >= 30) return `${unused}% of seats unused.`;
      }
      return 'Well used.';
    }
  }
}

/** Short name for the "Move to …" button ("Adobe" rather than "Creative Cloud for teams"). */
export const moveLabel = (appName: string, alternativeName: string) => entryFor(appName)?.moveTo ?? alternativeName;
