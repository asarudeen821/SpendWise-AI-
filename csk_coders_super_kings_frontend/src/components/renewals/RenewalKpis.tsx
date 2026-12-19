import type { RenewalsResponse } from '@/api/renewals';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const contracts = (n: number) =>
  `${n.toLocaleString('en-IN')} ${n === 1 ? 'contract' : 'contracts'}`;

/** The four figures across the top of Renewals, as on the board. */
export function RenewalKpis({ summary }: { summary: RenewalsResponse['summary'] }) {
  const need = summary.needDecision;
  const tiles = [
    {
      label: 'Renewing in 30 days',
      value: summary.in30.yearlyCost.formatted,
      note: contracts(summary.in30.count),
    },
    {
      label: 'Renewing in 90 days',
      value: summary.in90.yearlyCost.formatted,
      note: contracts(summary.in90.count),
    },
    {
      label: 'Need a decision',
      value: need.count.toLocaleString('en-IN'),
      note:
        need.noticeTomorrow > 0
          ? `${need.noticeTomorrow} notice ${need.noticeTomorrow === 1 ? 'date is' : 'dates are'} tomorrow`
          : need.count > 0
            ? 'Decide before the notice dates'
            : 'Nothing waiting on you',
      tone: need.count > 0 ? ('danger' as const) : undefined,
    },
    {
      label: 'Savings at stake',
      value: summary.savingsAtStake.formatted,
      note: 'if the ideas are approved',
      tone: 'success' as const,
    },
  ];
  return (
    <section aria-label="Renewal totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <Card key={t.label} className={cn('p-4 sm:p-5', t.tone === 'danger' && 'border-danger')}>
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

export function RenewalKpisSkeleton() {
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
