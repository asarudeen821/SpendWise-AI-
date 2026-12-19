import type { ExecutionCounts, TaskFilter } from '@/api/execution';
import { cn } from '@/lib/utils';
import { CHIPS } from './labels';

interface ExecutionChipsProps {
  filter: TaskFilter | undefined;
  counts: ExecutionCounts;
  onFilter: (next: TaskFilter | undefined) => void;
}

/** All, to do and in progress, waiting to verify, realised, failed: each with its count. */
export function ExecutionChips({ filter, counts, onFilter }: ExecutionChipsProps) {
  return (
    <div role="group" aria-label="Show tasks" className="flex flex-wrap gap-2">
      {CHIPS.map((chip) => {
        const active = chip.value === filter;
        return (
          <button
            key={chip.label}
            type="button"
            aria-pressed={active}
            onClick={() => onFilter(chip.value)}
            className={cn(
              'h-10 cursor-pointer whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
              active
                ? 'border-primary bg-primary text-white'
                : 'border-border bg-card text-foreground hover:bg-background',
            )}
          >
            {chip.label} · {chip.count(counts)}
          </button>
        );
      })}
    </div>
  );
}
