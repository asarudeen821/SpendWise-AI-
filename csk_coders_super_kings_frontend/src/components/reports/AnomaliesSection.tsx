import { CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Anomaly } from '@/api/reports';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useSetAnomalyStatus } from '@/hooks/useReports';
import { formatDate } from '@/lib/formatDate';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';
import { anomalyTypeOf } from './labels';

interface Props {
  items: Anomaly[];
  slug: string;
  desktop: boolean;
  canCheck: boolean;
}

/** A type this screen doesn't know yet gets a neutral pill, never a crash. */
function TypePill({ type }: { type: string }) {
  const t = anomalyTypeOf(type);
  return (
    <span className={cn('inline-flex rounded-full px-2.5 py-1 text-xs font-semibold', t.className)}>
      {t.label}
    </span>
  );
}

/** The one action: mark as checked. Once checked, say who did it and when. */
function RowAction({
  anomaly,
  canCheck,
  busy,
  onCheck,
}: {
  anomaly: Anomaly;
  canCheck: boolean;
  busy: boolean;
  onCheck: () => void;
}) {
  if (anomaly.status === 'CHECKED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-success">
        <CheckCircle2 className="size-4" aria-hidden="true" />
        Checked
        <span className="sr-only">
          {anomaly.checkedBy ? ` by ${anomaly.checkedBy.name}` : ''}
          {anomaly.checkedAt ? ` on ${formatDate(anomaly.checkedAt)}` : ''}
        </span>
      </span>
    );
  }
  if (!canCheck) return null;
  return (
    <Button variant="outline" size="sm" onClick={onCheck} disabled={busy}>
      {busy ? 'Saving…' : 'Mark as checked'}
      <span className="sr-only">: {anomaly.app.name}</span>
    </Button>
  );
}

/** "Kavya L. on 7 Dec 2026", or "Not checked yet". */
function CheckedBy({ anomaly }: { anomaly: Anomaly }) {
  if (!anomaly.checkedBy) {
    return <span className="text-muted-foreground">Not checked yet</span>;
  }
  return (
    <span className="text-foreground">
      {anomaly.checkedBy.name}
      {anomaly.checkedAt ? (
        <span className="text-muted-foreground"> on {formatDate(anomaly.checkedAt)}</span>
      ) : null}
    </span>
  );
}

export function AnomaliesSkeleton() {
  return (
    <Card className="grid gap-3 p-5">
      <Skeleton className="h-6 w-80" />
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-14" />
      ))}
    </Card>
  );
}

/** "Unusual spending and price changes": open findings first, each with one action. */
export function AnomaliesSection({ items, slug, desktop, canCheck }: Props) {
  const setStatus = useSetAnomalyStatus();
  const busyId = setStatus.isPending ? setStatus.variables?.anomaly.id : undefined;
  const check = (anomaly: Anomaly) => setStatus.mutate({ anomaly, status: 'CHECKED' });

  // Open ones first, newest first inside each group
  const rows = [...items].sort(
    (a, b) =>
      Number(a.status === 'CHECKED') - Number(b.status === 'CHECKED') ||
      b.detectedAt.localeCompare(a.detectedAt),
  );
  const open = items.filter((a) => a.status === 'OPEN').length;

  return (
    <Card role="region" aria-labelledby="anomalies-heading" className="overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-2 p-5 pb-4">
        <div>
          <h2 id="anomalies-heading" className="font-heading text-lg font-semibold">
            Unusual spending and price changes
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            We compare every bill with past bills, the contract and card spend.
          </p>
        </div>
        {items.length > 0 && (
          <p className="text-sm font-medium text-muted-foreground" aria-live="polite">
            {open === 0 ? 'All checked' : `${open} to check`}
          </p>
        )}
      </div>

      {items.length === 0 ? (
        <EmptyState
          className="border-t border-border"
          title="Nothing unusual right now"
          body="We check every bill as it arrives and will list any price change or odd bill here."
          action={
            <Button variant="outline" asChild>
              <Link to={paths.companyPage(slug, 'subscriptions')}>See subscriptions</Link>
            </Button>
          }
        />
      ) : desktop ? (
        <div className="overflow-x-auto border-t border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold">
                <th scope="col" className="px-5 py-3">
                  App and what we noticed
                </th>
                <th scope="col" className="px-3 py-3">
                  Type
                </th>
                <th scope="col" className="px-3 py-3 text-right">
                  Change
                </th>
                <th scope="col" className="px-3 py-3">
                  Checked by
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr
                  key={a.id}
                  className={cn(
                    'border-t border-border align-middle',
                    a.status === 'CHECKED' && 'opacity-70',
                  )}
                >
                  <td className="px-5 py-3.5">
                    <p className="font-semibold text-foreground">{a.app.name}</p>
                    <p className="text-muted-foreground">{a.noticed}</p>
                  </td>
                  <td className="px-3 py-3.5">
                    <TypePill type={a.type} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3.5 text-right font-semibold tabular-nums text-danger">
                    {a.change}
                  </td>
                  <td className="px-3 py-3.5">
                    <CheckedBy anomaly={a} />
                  </td>
                  <td className="whitespace-nowrap px-5 py-3.5 text-right">
                    <RowAction
                      anomaly={a}
                      canCheck={canCheck}
                      busy={busyId === a.id}
                      onCheck={() => check(a)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="grid gap-3 border-t border-border p-4">
          {rows.map((a) => (
            <li
              key={a.id}
              className={cn(
                'grid gap-2 rounded-card border border-border bg-card p-4',
                a.status === 'CHECKED' && 'opacity-70',
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold text-foreground">{a.app.name}</p>
                <p className="whitespace-nowrap font-semibold tabular-nums text-danger">
                  {a.change}
                </p>
              </div>
              <p className="text-sm text-muted-foreground">{a.noticed}</p>
              <p className="text-xs">
                <span className="text-muted-foreground">Checked by: </span>
                <CheckedBy anomaly={a} />
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <TypePill type={a.type} />
                <RowAction
                  anomaly={a}
                  canCheck={canCheck}
                  busy={busyId === a.id}
                  onCheck={() => check(a)}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
