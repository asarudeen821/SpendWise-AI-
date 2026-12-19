import type { Attention, Subscription } from '@/api/subscriptions';
import { formatDate } from '@/lib/formatDate';
import { cn } from '@/lib/utils';

const PILL: Record<Attention, { label: string; className: string }> = {
  good: { label: 'All good', className: 'bg-success/10 text-success' },
  low: { label: 'Low use', className: 'bg-warning/10 text-warning' },
  overlap: { label: 'Overlaps', className: 'bg-primary/10 text-primary' },
  decide: { label: 'Decide soon', className: 'bg-danger-soft text-danger' },
};

export function AttentionCell({ attention }: { attention: Subscription['attention'] }) {
  const pill = PILL[attention.kind];
  return (
    <div className="grid gap-1">
      <span
        className={cn('w-fit rounded-md px-2 py-0.5 text-[11px] font-semibold', pill.className)}
      >
        {pill.label}
      </span>
      <span className="text-xs text-muted-foreground">{attention.note}</span>
    </div>
  );
}

/** "176 of 200 · 88%" with a bar. The bar turns amber under 50% use. */
export function SeatsCell({ used, paid }: { used: number; paid: number }) {
  const pct = paid > 0 ? Math.round((used / paid) * 100) : 0;
  return (
    <div className="grid gap-1.5">
      <span className="text-xs text-muted-foreground">
        <strong className="font-semibold text-foreground">{used.toLocaleString('en-IN')}</strong> of{' '}
        {paid.toLocaleString('en-IN')} · {pct}%
      </span>
      <span
        role="img"
        aria-label={`${pct}% of seats in use`}
        className="block h-1.5 w-24 overflow-hidden rounded-full bg-primary/10"
      >
        <span
          className={cn('block h-full rounded-full', pct < 50 ? 'bg-warning' : 'bg-primary')}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </span>
    </div>
  );
}

const DAY = 24 * 3600 * 1000;

/** Renewal date; red when it is under 30 days away. */
export function RenewsCell({ iso }: { iso: string | null }) {
  if (!iso) return <span className="text-muted-foreground">—</span>;
  const days = Math.ceil((Date.parse(`${iso}T00:00:00`) - Date.now()) / DAY);
  const soon = days >= 0 && days < 30;
  return (
    <span className={cn(soon && 'font-semibold text-danger')}>
      {formatDate(iso)}
      {soon && <span className="sr-only"> (renews in under 30 days)</span>}
    </span>
  );
}

export function AppTile({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-8 shrink-0 place-items-center rounded-lg bg-background font-heading text-sm font-bold text-muted-foreground"
    >
      {name.charAt(0)}
    </span>
  );
}
