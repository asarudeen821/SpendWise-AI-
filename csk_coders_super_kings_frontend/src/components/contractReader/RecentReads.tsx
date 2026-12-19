import { Link } from 'react-router-dom';
import type { ExtractJobSummary } from '@/api/contractReader';
import { InlineError } from '@/components/common/InlineError';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { formatDate } from '@/lib/formatDate';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';
import { STATUS_LABEL } from './readerFormat';

interface Props {
  slug: string;
  items: ExtractJobSummary[] | undefined;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}

const statusOf = (j: ExtractJobSummary) => (j.contractId ? 'SAVED' : j.status);

const TONE: Record<ReturnType<typeof statusOf>, string> = {
  QUEUED: 'bg-primary/10 text-primary',
  READING: 'bg-primary/10 text-primary',
  DONE: 'bg-warning-soft text-warning',
  FAILED: 'bg-danger-soft text-danger',
  SAVED: 'bg-success/10 text-success',
};

function StatusPill({ job }: { job: ExtractJobSummary }) {
  const s = statusOf(job);
  return (
    <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold', TONE[s])}>
      {STATUS_LABEL[s]}
    </span>
  );
}

/** A saved reading opens its contract; the others open the reading. */
const linkFor = (slug: string, j: ExtractJobSummary) =>
  j.contractId
    ? paths.companyPage(slug, `contracts?contract=${encodeURIComponent(j.contractId)}`)
    : paths.contractReader(slug, j.id);

/** The last 5 readings: file name, app, status and date. A table from 768px, cards below. */
export function RecentReads({ slug, items, loading, error, onRetry }: Props) {
  const desktop = useIsDesktop();

  let body;
  if (error) {
    body = <InlineError message="We couldn't load your recent readings." onRetry={onRetry} />;
  } else if (loading || !items) {
    body = (
      <div className="grid gap-2" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-11 w-full" />
        ))}
      </div>
    );
  } else if (items.length === 0) {
    body = (
      <p className="text-muted-foreground">Nothing read yet. Try the sample to see how it works.</p>
    );
  } else if (desktop) {
    body = (
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th scope="col" className="py-2 pr-3 font-semibold">
              File
            </th>
            <th scope="col" className="py-2 pr-3 font-semibold">
              App
            </th>
            <th scope="col" className="py-2 pr-3 font-semibold">
              Status
            </th>
            <th scope="col" className="py-2 font-semibold">
              Date
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((j) => (
            <tr key={j.id} className="border-t border-border">
              <td className="max-w-[18rem] py-2.5 pr-3">
                <Link
                  to={linkFor(slug, j)}
                  className="block truncate font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {j.fileName}
                </Link>
              </td>
              <td className="py-2.5 pr-3">
                {j.appName ?? <span className="text-muted-foreground">Not matched</span>}
              </td>
              <td className="py-2.5 pr-3">
                <StatusPill job={j} />
              </td>
              <td className="py-2.5 whitespace-nowrap">{formatDate(j.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  } else {
    body = (
      <ul className="grid gap-2" aria-label="Read recently">
        {items.map((j) => (
          <li key={j.id}>
            <Link
              to={linkFor(slug, j)}
              className="grid gap-1 rounded-control border border-border p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="truncate font-medium text-primary">{j.fileName}</span>
              <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <StatusPill job={j} />
                <span>{j.appName ?? 'Not matched'}</span>
                <span aria-hidden="true">·</span>
                <span>{formatDate(j.createdAt)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <Card className="grid gap-3 p-5">
      <h2 className="font-heading text-lg font-semibold">Read recently</h2>
      {body}
    </Card>
  );
}
