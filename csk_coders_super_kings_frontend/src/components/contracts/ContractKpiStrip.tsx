import type { ContractFilter, ContractSummary } from '@/api/contracts';
import { SpotlightCard } from '@/components/design/SpotlightCard';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { formatContractValue } from './contractFormat';

interface Tile {
  label: string;
  value: string;
  note: string;
  tone?: 'danger' | 'warning';
  /** Clicking the figure shows those contracts. */
  filter?: ContractFilter;
}

interface Props {
  summary: ContractSummary;
  filter: ContractFilter | null;
  onFilterChange: (filter: ContractFilter | null) => void;
}

/** The four figures across the top of Contracts. Always the whole company. */
export function ContractKpiStrip({ summary, filter, onFilterChange }: Props) {
  const n = (v: number) => v.toLocaleString('en-IN');
  const tiles: Tile[] = [
    {
      label: 'Contracts',
      value: n(summary.contracts),
      note: `${formatContractValue(summary.valuePerYear.value)} a year in total`,
    },
    {
      label: 'Last day to change in 30 days',
      value: n(summary.noticeIn30Days),
      note: `${n(summary.decideNow)} ${summary.decideNow === 1 ? 'needs' : 'need'} a decision now`,
      tone: summary.noticeIn30Days > 0 ? 'danger' : undefined,
      filter: 'notice30',
    },
    {
      label: 'Auto-renew',
      value: `${n(summary.autoRenew)} of ${n(summary.contracts)}`,
      note: 'Renew unless you act',
      filter: 'autoRenew',
    },
    {
      label: 'Missing documents',
      value: n(summary.missingDocument),
      note: 'Upload so AI can read them',
      tone: summary.missingDocument > 0 ? 'warning' : undefined,
      filter: 'missingDocument',
    },
  ];

  return (
    <section aria-label="Contract totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => {
        const body = (
          <>
            <span className="block text-xs text-muted-foreground">{t.label}</span>
            <span
              className={cn(
                'mt-1 block font-heading text-[22px] font-semibold leading-tight tabular-nums',
                t.tone === 'danger' && 'text-danger',
                t.tone === 'warning' && 'text-warning',
              )}
            >
              {t.value}
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">{t.note}</span>
          </>
        );
        if (!t.filter) {
          return (
            <SpotlightCard tile key={t.label} className="p-4">
              {body}
            </SpotlightCard>
          );
        }
        const active = filter === t.filter;
        return (
          <SpotlightCard
            tile
            key={t.label}
            className={cn('p-0', active && 'border-primary/50 ring-1 ring-primary/30')}
          >
            <button
              type="button"
              aria-pressed={active}
              onClick={() => onFilterChange(active ? null : t.filter!)}
              className="h-full w-full rounded-[inherit] p-4 text-left hover:bg-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {body}
            </button>
          </SpotlightCard>
        );
      })}
    </section>
  );
}

export function ContractKpiStripSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <Card key={i} className="grid gap-2 p-4">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-6 w-16" />
          <Skeleton className="h-3 w-32" />
        </Card>
      ))}
    </div>
  );
}
