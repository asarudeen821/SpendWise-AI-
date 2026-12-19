import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** Grey pulsing placeholder block shown while content loads. Hidden from screen readers. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn('sw-shimmer rounded-control bg-border/70', className)}
      {...props}
    />
  );
}
