import { CheckCircle2, FileUp, Plus, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { DataChecksResponse } from '@/api/integrations';
import { InlineError } from '@/components/common/InlineError';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';

interface Props {
  slug: string;
  data: DataChecksResponse | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  /** May upload files. */
  canImport: boolean;
  /** May add at least one kind of record by hand. */
  canAdd: boolean;
  onImport: () => void;
}

export function DataChecksCard({
  slug,
  data,
  loading,
  failed,
  onRetry,
  canImport,
  canAdd,
  onImport,
}: Props) {
  return (
    <Card className="p-5" aria-labelledby="data-checks-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="data-checks-title" className="font-heading text-lg font-semibold">
            Data checks
          </h3>
          <p className="text-sm text-muted-foreground">
            We look at every file before it changes anything.
          </p>
        </div>
        {canImport || canAdd ? (
          <div className="flex flex-wrap gap-2">
            {canImport ? (
              <Button type="button" onClick={onImport}>
                <FileUp aria-hidden="true" />
                Import CSV or Excel
              </Button>
            ) : null}
            {canAdd ? (
              <Link
                to={paths.companyPage(slug, 'integrations/add')}
                className={buttonVariants({ variant: 'outline' })}
              >
                <Plus aria-hidden="true" />
                Add manually
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      {data?.lastImport ? (
        <p
          role="status"
          className="mt-4 flex items-center gap-2 rounded-control bg-success/10 px-3 py-2 text-sm font-medium text-success"
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          Imported {data.lastImport.rows} good {data.lastImport.rows === 1 ? 'row' : 'rows'}.
        </p>
      ) : null}

      {failed ? (
        <InlineError
          className="mt-4"
          message="We could not load the data checks."
          onRetry={onRetry}
        />
      ) : (
        <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {loading || !data
            ? Array.from({ length: 4 }, (_, i) => (
                <li key={i}>
                  <Skeleton className="h-24 w-full" />
                </li>
              ))
            : data.checks.map((c) => {
                const ok = c.state === 'passed';
                return (
                  <li
                    key={c.key}
                    className={cn(
                      'rounded-control border p-3',
                      ok ? 'border-border' : 'border-warning/40 bg-warning/10',
                    )}
                  >
                    <p className="flex items-center gap-2 text-sm font-semibold">
                      {ok ? (
                        <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
                      ) : (
                        <TriangleAlert className="size-4 text-warning" aria-hidden="true" />
                      )}
                      {c.title}
                    </p>
                    <p
                      className={cn(
                        'mt-1 text-xs font-semibold',
                        ok ? 'text-success' : 'text-warning',
                      )}
                    >
                      {ok ? 'Passed' : 'Needs a look'}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">{c.detail}</p>
                    {!ok && c.action && canAdd ? (
                      <Link
                        className="mt-2 inline-block rounded text-xs font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        to={paths.companyPage(slug, c.action.to)}
                      >
                        {c.action.label}
                      </Link>
                    ) : null}
                  </li>
                );
              })}
        </ul>
      )}
    </Card>
  );
}
