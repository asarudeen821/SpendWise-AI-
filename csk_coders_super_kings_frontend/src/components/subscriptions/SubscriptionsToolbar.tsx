import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  SubscriptionCounts,
  SubscriptionFilter,
  SubscriptionQuery,
} from '@/api/subscriptions';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { cn } from '@/lib/utils';

type Update = (
  patch: Partial<Record<'q' | 'filter' | 'dept' | 'owner', string | undefined>>,
) => void;

interface ToolbarProps {
  query: SubscriptionQuery;
  counts: SubscriptionCounts | undefined;
  departments: string[];
  owners: { id: string; name: string }[];
  update: Update;
  onClear: () => void;
  filtered: boolean;
}

const CHIPS: {
  key: SubscriptionFilter;
  label: string;
  count: keyof SubscriptionCounts;
}[] = [
  { key: 'all', label: 'All', count: 'all' },
  { key: 'needs-look', label: 'Needs a look', count: 'needsLook' },
  { key: 'renewing-soon', label: 'Renewing soon', count: 'renewingSoon' },
  { key: 'overlapping', label: 'Overlapping tools', count: 'overlapping' },
  { key: 'cancelled', label: 'Cancelled', count: 'cancelled' },
];

/** Filter chips, then search + department + owner, as on the board. The server counts and filters. */
export function SubscriptionsToolbar({
  query,
  counts,
  departments,
  owners,
  update,
  onClear,
  filtered,
}: ToolbarProps) {
  // Type freely; the list follows 300 ms after you stop
  const [text, setText] = useState(query.search ?? '');
  useEffect(() => setText(query.search ?? ''), [query.search]);
  useEffect(() => {
    if (text === (query.search ?? '')) return undefined;
    const id = window.setTimeout(() => update({ q: text.trim() || undefined }), 300);
    return () => window.clearTimeout(id);
  }, [text, query.search, update]);

  return (
    <div className="grid gap-3">
      <div role="group" aria-label="Filter apps" className="flex flex-wrap gap-2">
        {CHIPS.map((chip) => {
          const active = (query.filter ?? 'all') === chip.key;
          return (
            <button
              key={chip.key}
              type="button"
              aria-pressed={active}
              onClick={() => update({ filter: chip.key })}
              className={cn(
                'h-9 rounded-full border px-3.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                active
                  ? 'border-primary bg-primary text-white'
                  : 'border-border bg-card hover:border-primary',
              )}
            >
              {chip.label}
              {counts?.[chip.count] !== undefined &&
                ` · ${counts[chip.count]!.toLocaleString('en-IN')}`}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-[240px]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search by app or owner"
            placeholder="Search by app or owner"
            className="h-10 pl-9"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <NativeSelect
          aria-label="Department"
          className="h-10 w-full sm:w-[170px]"
          value={query.dept ?? ''}
          onChange={(e) => update({ dept: e.target.value || undefined })}
        >
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="Owner"
          className="h-10 w-full sm:w-[170px]"
          value={query.owner ?? ''}
          onChange={(e) => update({ owner: e.target.value || undefined })}
        >
          <option value="">All owners</option>
          {owners.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </NativeSelect>
        {filtered && (
          <button
            type="button"
            onClick={onClear}
            className="rounded-sm text-sm font-medium text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Clear
          </button>
        )}
        <p className="w-full text-xs text-muted-foreground lg:ml-auto lg:w-auto">
          "Seats in use" = people who opened the app in the last 30 days.
        </p>
      </div>
    </div>
  );
}
