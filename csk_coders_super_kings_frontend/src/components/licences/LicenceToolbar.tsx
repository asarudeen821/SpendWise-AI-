import type { LicenceFilter } from '@/api/licences';
import { cn } from '@/lib/utils';
import { SEAT_COLOURS } from './SeatBar';

const LEGEND = [
  { tone: SEAT_COLOURS.used, text: 'Used in last 30 days' },
  { tone: SEAT_COLOURS.idle, text: 'Assigned but not used' },
  { tone: SEAT_COLOURS.unassigned, text: 'Paid but not assigned' },
] as const;

const CHIPS: { value: LicenceFilter | undefined; label: string }[] = [
  { value: undefined, label: 'All apps' },
  { value: 'unassigned', label: 'Has unassigned seats' },
  { value: 'idle', label: 'Many unused seats' },
];

interface LicenceToolbarProps {
  filter: LicenceFilter | undefined;
  onFilter: (next: LicenceFilter | undefined) => void;
}

/** What the colours mean, and the three views of the table. */
export function LicenceToolbar({ filter, onFilter }: LicenceToolbarProps) {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <ul
        aria-label="What the colours mean"
        className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground"
      >
        {LEGEND.map((l) => (
          <li key={l.text} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={cn('size-2.5 rounded-sm', l.tone)} />
            {l.text}
          </li>
        ))}
      </ul>
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {CHIPS.map((chip) => {
          const active = chip.value === filter;
          return (
            <button
              key={chip.label}
              type="button"
              aria-pressed={active}
              onClick={() => onFilter(chip.value)}
              className={cn(
                'h-10 cursor-pointer rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                active
                  ? 'border-primary bg-primary text-white'
                  : 'border-border bg-card text-foreground hover:bg-background',
              )}
            >
              {chip.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
