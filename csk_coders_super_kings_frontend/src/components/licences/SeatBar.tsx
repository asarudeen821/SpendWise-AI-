import type { LicencePoolItem } from '@/api/licences';
import { cn } from '@/lib/utils';

export const SEAT_COLOURS = {
  used: 'bg-primary',
  idle: 'bg-[#f59e0b]',
  unassigned: 'bg-border',
} as const;

const n = (value: number) => value.toLocaleString('en-IN');

/** The words read out for the bar, with the real numbers. */
export function seatSummary(item: LicencePoolItem): string {
  return `${item.name}: ${n(item.active30d)} used in the last 30 days, ${n(item.idle)} given to someone but not used, ${n(item.unassigned)} paid but not given to anyone, out of ${n(item.paid)} seats paid for`;
}

/** One bar for all the seats paid for: used, given but not used, not given. The graphic carries the numbers in its label. */
export function SeatBar({ item, className }: { item: LicencePoolItem; className?: string }) {
  const total = Math.max(item.paid, 1);
  const pct = (value: number) => `${(value / total) * 100}%`;
  return (
    <div
      role="img"
      aria-label={seatSummary(item)}
      className={cn('flex h-2.5 w-full overflow-hidden rounded-full bg-border', className)}
    >
      <span className={SEAT_COLOURS.used} style={{ width: pct(item.active30d) }} />
      <span className={SEAT_COLOURS.idle} style={{ width: pct(item.idle) }} />
      <span className={SEAT_COLOURS.unassigned} style={{ width: pct(item.unassigned) }} />
    </div>
  );
}
