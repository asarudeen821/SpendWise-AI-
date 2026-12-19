import type { ApplicationKpis } from '@/api/applications';
import { SpotlightCard } from '@/components/design/SpotlightCard';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatLakhShort } from '@/lib/formatINR';
import { cn } from '@/lib/utils';

interface Tile {
  label: string;
  value: number;
  note: string;
  tone?: 'success' | 'warning' | 'primary';
}

const n = (v: number) => v.toLocaleString('en-IN');

/** The four figures across the top of Applications. Always the whole company, whatever the filters. */
export function ApplicationsKpiStrip({ kpis }: { kpis: ApplicationKpis }) {
  const tiles: Tile[] = [
    {
      label: 'Apps in use',
      value: kpis.inUse,
      note: `${n(kpis.paid)} paid · ${n(kpis.freeOrPersonal)} free or personal`,
    },
    {
      label: 'Approved',
      value: kpis.approved,
      note: 'Bought through procurement',
      tone: 'success',
    },
    {
      label: 'Not approved',
      value: kpis.notApproved,
      note: `${formatLakhShort(kpis.notApprovedYearlySpend.value)} a year`,
      tone: 'warning',
    },
    {
      label: 'Overlapping apps',
      value: kpis.overlapping,
      note: 'Same job as an approved app',
      tone: 'primary',
    },
  ];
  return (
    <section aria-label="Application totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <SpotlightCard tile key={t.label} className="p-4 sm:p-5">
          <p className="text-sm text-muted-foreground">{t.label}</p>
          <p
            className={cn(
              'mt-1 font-heading text-[26px] font-semibold leading-tight tabular-nums',
              t.tone === 'success' && 'text-success',
              t.tone === 'warning' && 'text-warning',
              t.tone === 'primary' && 'text-primary',
            )}
          >
            {n(t.value)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{t.note}</p>
        </SpotlightCard>
      ))}
    </section>
  );
}

export function ApplicationsKpiStripSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <Card key={i} className="grid gap-2 p-4 sm:p-5">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-16" />
          <Skeleton className="h-3 w-32" />
        </Card>
      ))}
    </div>
  );
}
