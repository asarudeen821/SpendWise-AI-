import type {
  RenewalStatusFilter,
  RenewalWindow,
  RenewalsQuery,
  RenewalsResponse,
} from '@/api/renewals';
import { DEFAULT_WINDOW } from '@/hooks/useRenewalParams';
import { cn } from '@/lib/utils';

type Patch = Partial<Record<'window' | 'status', string | undefined>>;

const chip = (active: boolean, small = false) =>
  cn(
    'rounded-full border font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
    small ? 'h-8 px-3 text-xs' : 'h-9 px-3 text-sm',
    active ? 'border-primary bg-primary text-white' : 'border-border bg-card hover:border-primary',
  );

const WINDOWS: { label: string; value: RenewalWindow }[] = [
  { label: '30 days', value: '30' },
  { label: '60 days', value: '60' },
  { label: '90 days', value: '90' },
  { label: 'All', value: 'all' },
];

/** The board's status chips, then how far ahead to look. */
export function RenewalFilters({
  query,
  counts,
  update,
}: {
  query: RenewalsQuery;
  counts: RenewalsResponse['summary']['counts'] | undefined;
  update: (patch: Patch) => void;
}) {
  const statusChips: { label: string; value: RenewalStatusFilter | undefined; count?: number }[] = [
    { label: 'Everything', value: undefined },
    { label: 'Needs a decision', value: 'needs_decision', count: counts?.needsDecision },
    { label: 'Being approved', value: 'being_approved', count: counts?.beingApproved },
  ];
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {statusChips.map((c) => (
          <button
            key={c.label}
            type="button"
            aria-pressed={query.status === c.value}
            onClick={() => update({ status: c.value })}
            className={chip(query.status === c.value)}
          >
            {c.label}
            {c.count !== undefined ? ` · ${c.count}` : ''}
          </button>
        ))}
      </div>
      <div role="group" aria-label="Renewing within" className="flex flex-wrap gap-1.5">
        {WINDOWS.map((w) => (
          <button
            key={w.value}
            type="button"
            aria-pressed={query.window === w.value}
            onClick={() => update({ window: w.value === DEFAULT_WINDOW ? undefined : w.value })}
            className={chip(query.window === w.value, true)}
          >
            {w.label}
          </button>
        ))}
      </div>
    </div>
  );
}
