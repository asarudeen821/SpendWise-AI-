import { Skeleton } from '@/components/ui/skeleton';

/** Same shape as the loaded screen: four totals, then the rows. */
export function LicencesSkeleton({ desktop }: { desktop: boolean }) {
  return (
    <div role="status" aria-label="Loading your seats" className="grid gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[104px] rounded-card" />
        ))}
      </div>
      <Skeleton className="h-10 w-full max-w-xl" />
      {desktop ? (
        <div className="grid gap-0 overflow-hidden rounded-card border border-border bg-card">
          {Array.from({ length: 8 }, (_, i) => (
            <div
              key={i}
              className="flex items-center gap-4 border-b border-border px-4 py-3 last:border-b-0"
            >
              <Skeleton className="h-6 w-36" />
              <Skeleton className="h-2.5 w-56 rounded-full" />
              <Skeleton className="ml-auto h-6 w-12" />
              <Skeleton className="h-6 w-12" />
              <Skeleton className="h-6 w-12" />
              <Skeleton className="h-10 w-48" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-44 rounded-card" />
          ))}
        </div>
      )}
    </div>
  );
}
