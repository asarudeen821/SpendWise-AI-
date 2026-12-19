import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

/** Your profile while it loads: header, then section cards. */
export function ProfileSkeleton() {
  return (
    <div className="grid gap-6" aria-busy="true" aria-label="Loading your profile">
      <div className="flex items-center gap-4">
        <Skeleton className="size-20 rounded-full" />
        <div className="grid gap-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-56" />
          <Skeleton className="h-4 w-36" />
        </div>
      </div>
      {[0, 1, 2, 3].map((n) => (
        <Card key={n} className="grid gap-4 p-6">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-72 max-w-full" />
          <div className="grid gap-3 sm:grid-cols-2">
            <Skeleton className="h-11" />
            <Skeleton className="h-11" />
          </div>
        </Card>
      ))}
    </div>
  );
}
