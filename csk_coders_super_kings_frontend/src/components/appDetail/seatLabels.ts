import type { Seat, SeatFilter, SeatStatus } from '@/api/subscriptionDetail';

export const FILTERS: { key: SeatFilter; label: string }[] = [
  { key: 'everyone', label: 'Everyone' },
  { key: 'one-app', label: 'Uses one app' },
  { key: 'rarely', label: 'Rarely used' },
  { key: 'not-used', label: 'Not used' },
  { key: 'moved', label: 'Moved team' },
  { key: 'left', label: 'Has left' },
];

export const STATUS_TONE: Record<SeatStatus, string> = {
  active: 'bg-success/10 text-success',
  'one-app': 'bg-warning/10 text-warning',
  rarely: 'bg-warning/10 text-warning',
  'not-used': 'bg-danger-soft text-danger',
  left: 'bg-danger-soft text-danger',
  moved: 'bg-primary/10 text-primary',
};

export const statusLabel = (s: Seat, company: string): string =>
  ({
    active: 'Active',
    'one-app': 'Uses one app',
    rarely: 'Rarely used',
    'not-used': 'Not used in 90 days',
    left: `Has left ${company}`,
    moved: 'Moved team',
  })[s.status];

export function lastUsed(s: Seat): string {
  if (s.status === 'rarely') return `Used ${s.usedDaysIn90} days in 90`;
  if (s.lastUsedDaysAgo === null) return 'Never';
  if (s.lastUsedDaysAgo === 0) return 'Today';
  if (s.lastUsedDaysAgo === 1) return 'Yesterday';
  return `${s.lastUsedDaysAgo} days ago`;
}
