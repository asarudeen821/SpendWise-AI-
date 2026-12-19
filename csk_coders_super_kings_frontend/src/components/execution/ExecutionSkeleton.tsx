import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

/** What the page looks like while its first answer is on the way. */
export function ExecutionSkeleton({ desktop }: { desktop: boolean }) {
  return (
    <div className="grid gap-5" aria-busy="true" aria-label="Loading execution">
      <Card className="p-5">
        <Skeleton className="h-5 w-40" />
        <div className="mt-4 grid grid-cols-1 gap-3 min-[540px]:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      </Card>
      <div className="flex flex-wrap gap-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-10 w-32 rounded-full" />
        ))}
      </div>
      {desktop ? (
        <Card className="grid gap-3 p-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </Card>
      ) : (
        <div className="grid gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-40 w-full" />
          ))}
        </div>
      )}
    </div>
  );
}
