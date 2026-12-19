const bar = 'h-2.5 animate-pulse rounded-md bg-border motion-reduce:animate-none';

/** Placeholder card while the companies load. Hidden from screen readers. */
export function CompanyCardSkeleton() {
  return (
    <div aria-hidden="true" className="grid gap-3 rounded-card border border-border bg-card p-4">
      <div className="flex items-center gap-2.5">
        <span className="size-[34px] shrink-0 animate-pulse rounded-lg bg-border motion-reduce:animate-none" />
        <div className="grid flex-1 gap-2">
          <span className={`${bar} w-2/3`} />
          <span className={`${bar} w-1/2`} />
        </div>
      </div>
      <span className={`${bar} w-3/5`} />
      <span className={`${bar} w-2/5`} />
    </div>
  );
}
