import { Link } from 'react-router-dom';
import type { AppUsage } from '@/api/usage';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';
import { ChartCard } from './ChartCard';

/** "Most used" (green) or "Least used" (red, each with "See idea"). App names open the app. */
export function AppUsageCard({
  kind,
  apps,
  slug,
  loading,
  error,
  onRetry,
  busy,
}: {
  kind: 'most' | 'least';
  apps: AppUsage[] | undefined;
  slug: string;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  busy?: boolean;
}) {
  const title = kind === 'most' ? 'Most used' : 'Least used';
  const rows = apps ?? [];
  const appLink = (a: AppUsage) =>
    paths.companyPage(slug, `applications/${encodeURIComponent(a.subscriptionId)}`);
  const ideaLink = (id: string) =>
    paths.companyPage(slug, `savings-ideas?idea=${encodeURIComponent(id)}`);

  return (
    <ChartCard
      title={title}
      loading={loading}
      error={error ? `We couldn't load the ${kind} used apps.` : null}
      onRetry={onRetry}
      busy={busy}
      empty={
        rows.length === 0 ? <p className="text-sm text-muted-foreground">No apps match.</p> : null
      }
      rows={rows}
      rowKey={(a) => a.subscriptionId}
      columns={[
        { header: 'App', cell: (a) => a.app },
        { header: 'Seats in use', cell: (a) => `${a.usedPct}%`, numeric: true },
        {
          header: 'Seats used',
          cell: (a) =>
            `${a.activeSeats.toLocaleString('en-IN')} of ${a.paidSeats.toLocaleString('en-IN')}`,
          numeric: true,
        },
      ]}
    >
      <ul className="grid gap-3">
        {rows.map((a) => (
          <li key={a.subscriptionId}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <Link
                to={appLink(a)}
                className="min-w-0 truncate font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
              >
                {a.app}
              </Link>
              <span className="flex shrink-0 items-baseline gap-3">
                {kind === 'least' && a.ideaId && (
                  <Link
                    to={ideaLink(a.ideaId)}
                    aria-label={`See idea for ${a.app}`}
                    className="text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                  >
                    See idea
                  </Link>
                )}
                <span
                  className={cn(
                    'font-semibold tabular-nums',
                    kind === 'most' ? 'text-success' : 'text-danger',
                  )}
                >
                  {a.usedPct}%
                </span>
              </span>
            </div>
            <span
              className="mt-1.5 block h-2 overflow-hidden rounded-full bg-primary/10"
              aria-hidden="true"
            >
              <span
                className={cn(
                  'block h-full rounded-full',
                  kind === 'most' ? 'bg-success' : 'bg-danger',
                )}
                style={{ width: `${Math.min(a.usedPct, 100)}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
    </ChartCard>
  );
}
