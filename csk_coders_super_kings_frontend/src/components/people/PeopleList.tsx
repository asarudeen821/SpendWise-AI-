import { motion, useReducedMotion } from 'framer-motion';
import type { PersonListItem } from '@/api/people';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatINR } from '@/lib/formatINR';
import { cn } from '@/lib/utils';
import { avatarFor, Pill, plural, TAG } from './labels';

interface Props {
  items: PersonListItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** "Showing 5 of 4,210" */
  of: number;
  sampleData: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
}

const LIST_EASE = [0.16, 1, 0.3, 1] as const;

/** One row per person: avatar, name, "Design · 5 apps · ₹31,920/yr" and a tag. */
export function PeopleList({
  items,
  selectedId,
  onSelect,
  of,
  sampleData,
  hasMore,
  loadingMore,
  onMore,
}: Props) {
  const reduce = useReducedMotion();

  return (
    <div>
      <ul aria-label="People" className="divide-y divide-border/70">
        {items.map((p, index) => {
          const tag = TAG[p.tag];
          const line = `${p.team ?? 'No team'} · ${plural(p.appsCount, 'app')} · ${formatINR(p.yearlyCost.value)}/yr`;
          const selected = p.id === selectedId;
          return (
            <motion.li
              key={p.id}
              initial={reduce ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: reduce ? 0 : 0.4,
                ease: LIST_EASE,
                delay: Math.min(index, 12) * 0.025,
              }}
            >
              <button
                type="button"
                aria-current={selected ? 'true' : undefined}
                aria-label={`${p.name}, ${line}, ${tag.label}`}
                onClick={() => onSelect(p.id)}
                className={cn(
                  'group relative flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  selected ? 'bg-primary/[0.06]' : 'hover:bg-muted/45',
                )}
              >
                {selected && (
                  <motion.span
                    layoutId={reduce ? undefined : 'people-selected-bar'}
                    transition={{ duration: 0.35, ease: LIST_EASE }}
                    aria-hidden="true"
                    className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-primary"
                  />
                )}
                <span
                  className={cn(
                    'rounded-full transition-shadow duration-200',
                    selected && 'ring-2 ring-primary/30 ring-offset-2 ring-offset-card',
                  )}
                >
                  <UserAvatar name={p.name} avatar={avatarFor(p.name, p.initials)} />
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      'block truncate text-sm font-semibold transition-colors',
                      selected && 'text-primary',
                    )}
                  >
                    {p.name}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {line}
                  </span>
                </span>
                <Pill className={tag.className}>{tag.label}</Pill>
              </button>
            </motion.li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
        <p>
          Showing {items.length.toLocaleString('en-IN')} of {of.toLocaleString('en-IN')}
          {sampleData ? ' · sample data' : ''}
        </p>
        {hasMore && (
          <Button type="button" variant="outline" size="sm" onClick={onMore} disabled={loadingMore}>
            {loadingMore ? 'Loading…' : 'Show more'}
          </Button>
        )}
      </div>
    </div>
  );
}

export function PeopleListSkeleton() {
  return (
    <div role="status" aria-label="Loading people" className="divide-y divide-border">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3.5">
          <Skeleton className="size-10 rounded-full" />
          <div className="grid flex-1 gap-1.5">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-3/4" />
          </div>
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
      ))}
    </div>
  );
}
