import type { Avatar } from '@/api/profile';
import type { PersonTag, SeatUsage } from '@/api/people';
import { cn } from '@/lib/utils';

/** List tags as on the board. */
export const TAG: Record<PersonTag, { label: string; className: string }> = {
  ALL_IN_USE: { label: 'All in use', className: 'bg-success/10 text-success' },
  UNUSED: { label: 'Unused seats', className: 'bg-warning-soft text-warning' },
  LEFT: { label: 'Left', className: 'bg-danger-soft text-danger' },
  MOVED: { label: 'Moved team', className: 'bg-primary/10 text-primary' },
};

export const USAGE: Record<SeatUsage, { label: string; className: string }> = {
  IN_USE: { label: 'In use', className: 'bg-success/10 text-success' },
  RARELY_USED: { label: 'Rarely used', className: 'bg-warning-soft text-warning' },
  NOT_USED: { label: 'Not used', className: 'bg-danger-soft text-danger' },
};

export function Pill({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold',
        className,
      )}
    >
      {children}
    </span>
  );
}

const COLOURS = [
  '#3B5BDB',
  '#0C8599',
  '#2B8A3E',
  '#E8590C',
  '#AE3EC9',
  '#C2255C',
  '#5F3DC4',
  '#1971C2',
];

/** The same colour for a person every time. */
export function avatarFor(name: string, initials: string): Avatar {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { kind: 'INITIALS', initials, colour: COLOURS[h % COLOURS.length]! };
}

const n = (v: number) => v.toLocaleString('en-IN');
export const plural = (count: number, one: string, many = `${one}s`) =>
  `${n(count)} ${count === 1 ? one : many}`;

/** "Last used 3 days ago", "Last used today", "Never used". */
export function lastUsed(days: number | null) {
  if (days === null) return 'Never used';
  if (days === 0) return 'Last used today';
  if (days === 1) return 'Last used yesterday';
  return `Last used ${n(days)} days ago`;
}
