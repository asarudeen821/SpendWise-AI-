import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { TeamUsage, UsagePeriod, UsageQuery } from '@/api/usage';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { cn } from '@/lib/utils';

type Patch = Partial<Record<'period' | 'dept' | 'app', string | undefined>>;

/** The board's chips (the API also takes 30d, which links can still use). */
const CHIPS: { label: string; period: UsagePeriod }[] = [
  { label: '90 days', period: '90d' },
  { label: '6 months', period: '6m' },
  { label: '12 months', period: '12m' },
];

/** Period chips, the "All teams" select and an app search, in one row. */
export function UsageToolbar({
  query,
  teams,
  update,
}: {
  query: UsageQuery;
  teams: TeamUsage[] | undefined;
  update: (patch: Patch) => void;
}) {
  // Type freely; the page follows 300 ms after you stop
  const [text, setText] = useState(query.app ?? '');
  useEffect(() => setText(query.app ?? ''), [query.app]);
  useEffect(() => {
    if (text.trim() === (query.app ?? '')) return undefined;
    const id = window.setTimeout(() => update({ app: text.trim() || undefined }), 300);
    return () => window.clearTimeout(id);
  }, [text, query.app, update]);

  const options = [...(teams ?? [])].sort((a, b) => a.team.localeCompare(b.team));
  // A team chosen by link that isn't in the list (e.g. no seats of the searched app) still shows
  const unknown = query.dept && !options.some((t) => t.departmentId === query.dept);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Period" className="flex flex-wrap gap-2">
        {CHIPS.map((chip) => {
          const active = query.period === chip.period;
          return (
            <button
              key={chip.period}
              type="button"
              aria-pressed={active}
              onClick={() => update({ period: chip.period })}
              className={cn(
                'h-11 rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                active
                  ? 'border-primary bg-primary text-white'
                  : 'border-border bg-card hover:border-primary',
              )}
            >
              {chip.label}
            </button>
          );
        })}
      </div>
      <div className="w-full sm:w-[200px]">
        <NativeSelect
          aria-label="Team"
          value={query.dept ?? ''}
          onChange={(e) => update({ dept: e.target.value || undefined })}
        >
          <option value="">All teams</option>
          {unknown && <option value={query.dept}>Chosen team</option>}
          {options.map((t) => (
            <option key={t.departmentId} value={t.departmentId}>
              {t.team}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="relative w-full sm:ml-auto sm:w-[240px]">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          aria-label="Search an app"
          placeholder="Search an app"
          className="h-11 pl-9"
          maxLength={100}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
    </div>
  );
}
