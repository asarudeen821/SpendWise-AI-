import type { VendorSummary } from '@/api/vendors';
import { SpotlightCard } from '@/components/design/SpotlightCard';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { formatChange, pct } from './vendorFormat';

interface Tile {
  label: string;
  value: string;
  note: string;
  tone?: 'warning';
}

/** The four figures across the top of the Vendors page. Always the whole company. */
export function VendorKpiStrip({ summary }: { summary: VendorSummary }) {
  const { renewingSoon: soon } = summary;
  const tiles: Tile[] = [
    {
      label: 'Vendors',
      value: summary.vendors.toLocaleString('en-IN'),
      note: `${summary.subscriptions.toLocaleString('en-IN')} ${summary.subscriptions === 1 ? 'subscription' : 'subscriptions'}`,
    },
    {
      label: 'Yearly spend',
      value: summary.yearlySpend.formatted,
      note:
        summary.changeVsLastYear === null
          ? 'No history yet'
          : `${formatChange(summary.changeVsLastYear)} vs last year`,
    },
    { label: 'Top 5 vendors', value: pct(summary.top5Share), note: 'of all software spend' },
    {
      label: `Renewing in ${soon.days} days`,
      value: `${soon.vendors} ${soon.vendors === 1 ? 'vendor' : 'vendors'}`,
      note: `${soon.atStake.formatted} at stake`,
      tone: soon.vendors > 0 ? 'warning' : undefined,
    },
  ];

  return (
    <section aria-label="Vendor totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <SpotlightCard tile key={t.label} className="p-4">
          <p className="text-xs text-muted-foreground">{t.label}</p>
          <p
            className={cn(
              'mt-1 font-heading text-[22px] font-semibold leading-tight tabular-nums',
              t.tone === 'warning' && 'text-warning',
            )}
          >
            {t.value}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{t.note}</p>
        </SpotlightCard>
      ))}
    </section>
  );
}

export function VendorKpiStripSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <Card key={i} className="grid gap-2 p-4">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-3 w-28" />
        </Card>
      ))}
    </div>
  );
}
