import { useState } from 'react';
import type { Seat, SeatFilter } from '@/api/subscriptionDetail';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { useSeats } from '@/hooks/useSubscriptionDetail';
import { formatDate } from '@/lib/formatDate';
import { cn } from '@/lib/utils';
import { ReassignDialog } from './ReassignDialog';
import { FILTERS, lastUsed, STATUS_TONE, statusLabel } from './seatLabels';

interface Props {
  appId: string;
  company: string;
  canReassign: boolean;
}

function Status({ seat, company }: { seat: Seat; company: string }) {
  return (
    <span className="grid gap-0.5">
      <span
        className={cn(
          'w-fit rounded-md px-2 py-0.5 text-[11px] font-semibold',
          STATUS_TONE[seat.status],
        )}
      >
        {statusLabel(seat, company)}
      </span>
      {seat.status === 'left' && seat.leftOn && (
        <span className="text-xs font-medium text-danger">Left on {formatDate(seat.leftOn)}</span>
      )}
    </span>
  );
}

const apps = (s: Seat) => (s.appsUsed.length ? s.appsUsed.join(', ') : 'None');

export function SeatsSection({ appId, company, canReassign }: Props) {
  const [filter, setFilter] = useState<SeatFilter>('everyone');
  const [target, setTarget] = useState<Seat | null>(null);
  const seats = useSeats(appId, filter);
  const isDesktop = useIsDesktop();
  const rows = seats.data?.items ?? [];
  const row = (s: Seat) => (s.status === 'left' ? 'bg-danger-soft/60' : '');

  return (
    <Card className="p-5">
      <h2 className="font-heading text-lg font-semibold">Who has a seat</h2>
      <div role="group" aria-label="Show people" className="mt-3 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={cn(
              'rounded-full border px-3 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              filter === f.key
                ? 'border-primary bg-primary text-white'
                : 'border-border bg-card hover:bg-background',
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="mt-4" aria-busy={seats.isFetching}>
        {seats.isError ? (
          <InlineError
            message="We couldn't load the people with seats."
            onRetry={() => void seats.refetch()}
          />
        ) : !seats.data ? (
          <div className="grid gap-2" role="status" aria-label="Loading people">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No one matches this view.
          </p>
        ) : isDesktop ? (
          <table className="w-full text-sm">
            <caption className="sr-only">People with a seat for this app</caption>
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Person
                </th>
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Team
                </th>
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Last used
                </th>
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Apps used (90 days)
                </th>
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Status
                </th>
                {canReassign && (
                  <th scope="col" className="py-2 font-semibold">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className={cn('border-b border-border/60 last:border-0', row(s))}>
                  <th scope="row" className="py-3 pr-3 text-left font-medium">
                    {s.person}
                  </th>
                  <td className="py-3 pr-3">{s.team}</td>
                  <td className="py-3 pr-3">{lastUsed(s)}</td>
                  <td className="py-3 pr-3">{apps(s)}</td>
                  <td className="py-3 pr-3">
                    <Status seat={s} company={company} />
                  </td>
                  {canReassign && (
                    <td className="py-3 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Reassign ${s.person}'s seat`}
                        onClick={() => setTarget(s)}
                      >
                        Reassign
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <ul className="grid gap-3">
            {rows.map((s) => (
              <li
                key={s.id}
                className={cn(
                  'grid gap-1.5 rounded-control border border-border p-3 text-sm',
                  row(s),
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold">{s.person}</span>
                  <Status seat={s} company={company} />
                </div>
                <span className="text-muted-foreground">
                  {s.team} · {lastUsed(s)}
                </span>
                <span className="text-muted-foreground">Apps used: {apps(s)}</span>
                {canReassign && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-1 w-fit"
                    aria-label={`Reassign ${s.person}'s seat`}
                    onClick={() => setTarget(s)}
                  >
                    Reassign
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {canReassign && (
        <ReassignDialog
          appId={appId}
          seat={target}
          candidates={seats.data?.candidates ?? []}
          onClose={() => setTarget(null)}
        />
      )}
    </Card>
  );
}
