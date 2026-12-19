import { useId, useState, type ReactNode } from 'react';
import { InlineError } from '@/components/common/InlineError';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { cn } from '@/lib/utils';

export interface TableColumn<R> {
  header: string;
  cell: (row: R) => ReactNode;
  numeric?: boolean;
}

interface Props<R> {
  title: string;
  /** Short legend or note at the top right ("--- Target 85%"). */
  legend?: ReactNode;
  /** Plain-words text under the chart. */
  caption?: ReactNode;
  loading: boolean;
  /** Message for the inline error; shown only when nothing loaded. */
  error?: string | null;
  onRetry?: () => void;
  /** Shown instead of the chart when there is nothing to draw. */
  empty?: ReactNode;
  /** The chart (decorative for screen readers: the table carries the figures). */
  children: ReactNode;
  /** The same figures as a table (cards under 768 px). */
  rows: R[];
  columns: TableColumn<R>[];
  rowKey: (row: R) => string;
  /** Hide the table toggle when the chart itself is already a list people can read. */
  className?: string;
  busy?: boolean;
}

/** A card with a chart and its "Show as table" toggle, loading skeleton, empty and error states. */
export function ChartCard<R>({
  title,
  legend,
  caption,
  loading,
  error,
  onRetry,
  empty,
  children,
  rows,
  columns,
  rowKey,
  className,
  busy,
}: Props<R>) {
  const [asTable, setAsTable] = useState(false);
  const titleId = useId();
  const isDesktop = useIsDesktop();
  const showToggle = !loading && !error && !empty;

  return (
    <Card
      className={cn('p-4 sm:p-5', className)}
      role="region"
      aria-labelledby={titleId}
      aria-busy={busy || loading}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={titleId} className="font-semibold">
          {title}
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          {legend}
          {showToggle && (
            <button
              type="button"
              aria-pressed={asTable}
              onClick={() => setAsTable((v) => !v)}
              className="rounded-md px-2 py-1 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {asTable ? 'Show as chart' : 'Show as table'}
            </button>
          )}
        </div>
      </div>

      <div className="mt-4">
        {loading ? (
          <div className="grid gap-3" aria-hidden="true" data-testid="chart-skeleton">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : error ? (
          <InlineError message={error} onRetry={() => onRetry?.()} />
        ) : empty ? (
          empty
        ) : asTable ? (
          isDesktop ? (
            <table className="w-full text-sm">
              <caption className="sr-only">{title}</caption>
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  {columns.map((c) => (
                    <th
                      key={c.header}
                      scope="col"
                      className={cn('py-2 pr-3 font-medium', c.numeric && 'text-right')}
                    >
                      {c.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={rowKey(r)} className="border-b last:border-0">
                    {columns.map((c, i) =>
                      i === 0 ? (
                        <th key={c.header} scope="row" className="py-2 pr-3 text-left font-medium">
                          {c.cell(r)}
                        </th>
                      ) : (
                        <td
                          key={c.header}
                          className={cn('py-2 pr-3', c.numeric && 'text-right tabular-nums')}
                        >
                          {c.cell(r)}
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <ul aria-label={title} className="grid gap-2">
              {rows.map((r) => (
                <li key={rowKey(r)} className="rounded-control border p-3 text-sm">
                  <p className="font-semibold">{columns[0]?.cell(r)}</p>
                  <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1">
                    {columns.slice(1).map((c) => (
                      <div key={c.header} className="contents">
                        <dt className="text-muted-foreground">{c.header}</dt>
                        <dd className="text-right tabular-nums">{c.cell(r)}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          )
        ) : (
          children
        )}
      </div>
      {caption && !loading && !error && !empty && (
        <p className="mt-3 text-sm text-muted-foreground">{caption}</p>
      )}
    </Card>
  );
}
