import type { TeamUsage } from '@/api/usage';
import { cn } from '@/lib/utils';
import { ChartCard } from './ChartCard';

/** Board colours: green from 85%, primary from 70%, amber below. */
export const toneOf = (pct: number) => (pct >= 85 ? 'success' : pct >= 70 ? 'primary' : 'warning');

const n = (v: number) => v.toLocaleString('en-IN');

/** "Seats in use by team": each row is a button that filters the whole page to that team. */
export function TeamUsageCard({
  teams,
  selected,
  onSelect,
  loading,
  error,
  onRetry,
  busy,
}: {
  teams: TeamUsage[] | undefined;
  selected: string | undefined;
  onSelect: (departmentId: string | undefined) => void;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  busy?: boolean;
}) {
  const rows = teams ?? [];
  return (
    <ChartCard
      title="Seats in use by team"
      legend={
        <span className="text-xs text-muted-foreground">Click a team to see only its numbers</span>
      }
      loading={loading}
      error={error ? "We couldn't load the teams." : null}
      onRetry={onRetry}
      busy={busy}
      empty={
        rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No team holds seats of these apps.</p>
        ) : null
      }
      rows={rows}
      rowKey={(t) => t.departmentId}
      columns={[
        { header: 'Team', cell: (t) => t.team },
        { header: 'People', cell: (t) => n(t.people), numeric: true },
        { header: 'Yearly cost', cell: (t) => t.yearlyCost.formatted, numeric: true },
        { header: 'Seats in use', cell: (t) => `${t.usedPct}%`, numeric: true },
      ]}
    >
      <ul className="grid gap-1">
        {rows.map((t) => {
          const tone = toneOf(t.usedPct);
          const active = selected === t.departmentId;
          return (
            <li key={t.departmentId}>
              <button
                type="button"
                aria-pressed={active}
                aria-label={`${t.team}: ${t.usedPct}% of seats in use, ${n(t.people)} people, ${t.yearlyCost.formatted} a year`}
                onClick={() => onSelect(active ? undefined : t.departmentId)}
                className={cn(
                  'block w-full rounded-md px-2 py-2 text-left hover:bg-background/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active && 'bg-primary/5 ring-1 ring-primary/40',
                  selected && !active && 'opacity-60',
                )}
              >
                <span className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0">
                    <span className="font-semibold">{t.team}</span>
                    <span className="text-muted-foreground">
                      {' '}
                      · {n(t.people)} people · {t.yearlyCost.formatted}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'font-semibold tabular-nums',
                      tone === 'warning' && 'text-warning',
                    )}
                  >
                    {t.usedPct}%
                  </span>
                </span>
                <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-primary/10">
                  <span
                    data-tone={tone}
                    className={cn(
                      'block h-full rounded-full',
                      tone === 'success' && 'bg-success',
                      tone === 'primary' && 'bg-primary',
                      tone === 'warning' && 'bg-warning',
                    )}
                    style={{ width: `${Math.min(t.usedPct, 100)}%` }}
                  />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </ChartCard>
  );
}
