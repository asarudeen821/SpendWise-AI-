import type { ContractCounts, ContractFilter } from '@/api/contracts';
import { cn } from '@/lib/utils';
import { FILTER_LABEL } from './contractFormat';

/** The chips on the board, in its order. The figures above filter by the other two. */
const CHIPS: { filter: ContractFilter | null; label: string; count: keyof ContractCounts }[] = [
  { filter: null, label: 'All', count: 'all' },
  { filter: 'decideNow', label: FILTER_LABEL.decideNow, count: 'decideNow' },
  { filter: 'inApproval', label: FILTER_LABEL.inApproval, count: 'inApproval' },
  { filter: 'missingDocument', label: FILTER_LABEL.missingDocument, count: 'missingDocument' },
];

interface Props {
  counts: ContractCounts;
  filter: ContractFilter | null;
  onChange: (filter: ContractFilter | null) => void;
}

export function ContractFilterChips({ counts, filter, onChange }: Props) {
  return (
    <div role="group" aria-label="Show contracts" className="flex flex-wrap gap-2">
      {CHIPS.map((chip) => {
        const active = filter === chip.filter;
        return (
          <button
            key={chip.label}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(chip.filter)}
            className={cn(
              'h-9 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-semibold transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
              active
                ? 'border-primary bg-primary text-white'
                : 'border-border bg-card text-foreground hover:bg-background',
            )}
          >
            {chip.label} · {counts[chip.count].toLocaleString('en-IN')}
          </button>
        );
      })}
    </div>
  );
}
