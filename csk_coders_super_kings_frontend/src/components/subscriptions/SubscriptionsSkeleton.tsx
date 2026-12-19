import { Skeleton } from '@/components/ui/skeleton';

/** Same rows as the loaded list, so nothing jumps. Cards on small screens, table rows from 768px. */
export function SubscriptionsSkeleton({ desktop }: { desktop: boolean }) {
  return (
    <div role="status" aria-label="Loading your apps" className="grid gap-0">
      {desktop ? (
        Array.from({ length: 8 }, (_, i) => (
          <div
            key={i}
            className="flex items-center gap-4 border-b border-border px-4 py-3 last:border-b-0"
          >
            <Skeleton className="size-4" />
            <Skeleton className="size-8 rounded-lg" />
            <Skeleton className="h-8 w-44" />
            <Skeleton className="ml-auto h-8 w-20" />
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-8 w-40" />
          </div>
        ))
      ) : (
        <div className="grid gap-3 p-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      )}
    </div>
  );
}
