import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ApplicationCounts, ApplicationsQuery } from '@/api/applications';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type Patch = Partial<Record<'status' | 'foundBy' | 'q', string | undefined>>;

interface Chip {
  label: string;
  count: keyof ApplicationCounts;
  status?: ApplicationsQuery['status'];
  foundBy?: ApplicationsQuery['foundBy'];
}

const CHIPS: Chip[] = [
  { label: 'All', count: 'all' },
  { label: 'Approved', count: 'approved', status: 'APPROVED' },
  { label: 'Not approved', count: 'notApproved', status: 'NOT_APPROVED' },
  { label: 'Under review', count: 'underReview', status: 'UNDER_REVIEW' },
  { label: 'Found through sign-ins', count: 'sso', foundBy: 'SSO' },
  { label: 'Found on cards', count: 'card', foundBy: 'CARD' },
];

interface Props {
  query: ApplicationsQuery;
  counts: ApplicationCounts | undefined;
  update: (patch: Patch) => void;
}

/** Search, then the filter chips with their counts, as on the board. */
export function ApplicationsToolbar({ query, counts, update }: Props) {
  // Type freely; the list follows 300 ms after you stop
  const [text, setText] = useState(query.q ?? '');
  useEffect(() => setText(query.q ?? ''), [query.q]);
  useEffect(() => {
    if (text.trim() === (query.q ?? '')) return undefined;
    const id = window.setTimeout(() => update({ q: text.trim() || undefined }), 300);
    return () => window.clearTimeout(id);
  }, [text, query.q, update]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:w-[300px]">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          aria-label="Search apps or categories"
          placeholder="Search apps or categories"
          className="h-11 pl-9"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <div role="group" aria-label="Filter apps" className="flex flex-wrap gap-2">
        {CHIPS.map((chip) => {
          const active = query.status === chip.status && query.foundBy === chip.foundBy;
          return (
            <button
              key={chip.label}
              type="button"
              aria-pressed={active}
              onClick={() => update({ status: chip.status, foundBy: chip.foundBy })}
              className={cn(
                'h-11 rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                active
                  ? 'border-primary bg-primary text-white'
                  : 'border-border bg-card hover:border-primary',
              )}
            >
              {chip.label}
              {counts && ` · ${counts[chip.count].toLocaleString('en-IN')}`}
            </button>
          );
        })}
      </div>
    </div>
  );
}
