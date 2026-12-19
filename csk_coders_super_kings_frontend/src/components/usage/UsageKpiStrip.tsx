import type { UsageKpis } from '@/api/usage';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface Tile {
  label: string;
  value: string;
  note: string;
  tone?: 'success' | 'danger';
}

const n = (v: number) => v.toLocaleString('en-IN');

function changeNote(pct: number | null) {
  if (pct === null) return 'Nothing to compare with yet';
  if (pct === 0) return 'Same as last month';
  return `${pct > 0 ? '+' : '−'}${Math.abs(pct)}% vs last month`;
}

/** The four figures across the top of Usage analytics, as on the board. */
export function UsageKpiStrip({ kpis }: { kpis: UsageKpis }) {
  const tiles: Tile[] = [
    {
      label: 'People using software this month',
      value: n(kpis.peopleActive),
      note: changeNote(kpis.peopleActiveChangePct),
      tone: 'success',
    },
    { label: 'Seats in use', value: `${kpis.seatsUsedPct}%`, note: `Target ${kpis.target}%` },
    {
      label: 'Apps under 50% use',
      value: n(kpis.appsUnder50),
      note: `${kpis.appsUnder50YearlyCost.formatted} a year`,
      tone: 'danger',
    },
    {
      label: 'Apps per person',
      value: kpis.appsPerPerson.toLocaleString('en-IN', { maximumFractionDigits: 1 }),
      note: kpis.topTeam
        ? `${kpis.topTeam.name} uses the most: ${kpis.topTeam.appsPerPerson.toLocaleString('en-IN', { maximumFractionDigits: 1 })}`
        : 'No team stands out yet',
    },
  ];
  return (
    <section aria-label="Usage totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <Card key={t.label} className="p-4 sm:p-5">
          <p className="text-sm text-muted-foreground">{t.label}</p>
          <p
            className={cn(
              'mt-1 font-heading text-[28px] font-semibold leading-tight tabular-nums',
              t.tone === 'success' && 'text-success',
              t.tone === 'danger' && 'text-danger',
            )}
          >
            {t.value}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{t.note}</p>
        </Card>
      ))}
    </section>
  );
}

export function UsageKpiStripSkeleton() {
  return (
    <div
      className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      aria-hidden="true"
      data-testid="kpi-skeleton"
    >
      {[0, 1, 2, 3].map((i) => (
        <Card key={i} className="grid gap-2 p-4 sm:p-5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-16" />
          <Skeleton className="h-3 w-32" />
        </Card>
      ))}
    </div>
  );
}
