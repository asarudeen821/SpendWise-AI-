import { Card } from '@/components/ui/card';

export function HelpSkeleton() {
  return (
    <div className="grid gap-6" aria-busy="true" aria-label="Loading help centre">
      <div>
        <div className="h-5 w-48 animate-pulse rounded bg-border/80" />
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} className="p-4">
              <div className="size-7 animate-pulse rounded-md bg-border/80" />
              <div className="mt-3 h-4 w-3/4 animate-pulse rounded bg-border/80" />
              <div className="mt-2 h-3 w-full animate-pulse rounded bg-border/60" />
              <div className="mt-4 h-3 w-16 animate-pulse rounded bg-border/60" />
            </Card>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Card className="p-6">
          <div className="h-5 w-40 animate-pulse rounded bg-border/80" />
          <div className="mt-4 grid gap-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded bg-border/60" />
            ))}
          </div>
        </Card>
        <Card className="p-6">
          <div className="h-5 w-40 animate-pulse rounded bg-border/80" />
          <div className="mt-4 grid gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-9 animate-pulse rounded bg-border/60" />
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
