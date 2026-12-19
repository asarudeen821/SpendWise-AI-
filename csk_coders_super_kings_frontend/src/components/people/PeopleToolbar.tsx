import { motion, useReducedMotion } from 'framer-motion';
import { Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PeopleFilter, PeopleQuery } from '@/api/people';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type Patch = Partial<Record<'filter' | 'q', string | undefined>>;

/** The board's chips. The API also takes inactive30, which links can still use. */
const CHIPS: { label: string; filter: PeopleFilter | undefined }[] = [
  { label: 'Everyone', filter: undefined },
  { label: 'Has unused seats', filter: 'unused' },
  { label: 'Left the company', filter: 'left_with_seats' },
  { label: 'Moved team', filter: 'moved' },
];

const CHIP_EASE = [0.16, 1, 0.3, 1] as const;

/** Search, then animated filter chips, above the people directory. */
export function PeopleToolbar({
  query,
  update,
}: {
  query: PeopleQuery;
  update: (patch: Patch) => void;
}) {
  const reduce = useReducedMotion();
  // Type freely; the list follows 300 ms after you stop
  const [text, setText] = useState(query.search ?? '');
  useEffect(() => setText(query.search ?? ''), [query.search]);
  useEffect(() => {
    if (text.trim() === (query.search ?? '')) return undefined;
    const id = window.setTimeout(() => update({ q: text.trim() || undefined }), 300);
    return () => window.clearTimeout(id);
  }, [text, query.search, update]);

  return (
    <div className="grid gap-3">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          aria-label="Search people"
          placeholder="Search by name, email or team"
          className="h-10 rounded-xl border-border/80 bg-background/70 pl-9 pr-9 text-sm shadow-xs transition-colors focus-visible:bg-card"
          maxLength={100}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {text.length > 0 && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setText('');
              update({ q: undefined });
            }}
            className="absolute right-2.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      <div
        role="group"
        aria-label="Show"
        className="flex flex-wrap gap-1.5 rounded-2xl bg-muted/55 p-1 ring-1 ring-border/60"
      >
        {CHIPS.map((chip) => {
          const active = query.filter === chip.filter;
          return (
            <button
              key={chip.label}
              type="button"
              aria-pressed={active}
              onClick={() => update({ filter: chip.filter })}
              className={cn(
                'relative h-8 rounded-xl px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                active ? 'text-white' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {active && (
                <motion.span
                  layoutId={reduce ? undefined : 'people-filter-pill'}
                  transition={{ duration: 0.4, ease: CHIP_EASE }}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-xl bg-brand-navy shadow-xs"
                />
              )}
              <span className="relative z-[1]">{chip.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
