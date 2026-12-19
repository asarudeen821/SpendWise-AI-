import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { NextStepsSkeleton } from './NextStepsSection';

/** Same grid as the loaded page, so nothing jumps when the data arrives. */
export function SummarySkeleton() {
  return (
    <div className="grid gap-4" role="status" aria-label="Loading your overview">
      <Card className="p-5">
        <Skeleton className="h-4 w-56" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-[104px]" />
          ))}
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <NextStepsSkeleton />
      </div>
      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[92px]" />
        ))}
      </div>
      <Card className="p-5">
        <Skeleton className="h-4 w-44" />
        <div className="mt-4 grid gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-7" />
          ))}
        </div>
      </Card>
      <Card className="p-5">
        <Skeleton className="h-4 w-36" />
        <div className="mt-4 grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      </Card>
    </div>
  );
}
