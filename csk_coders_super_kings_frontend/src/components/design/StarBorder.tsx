import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Redesign "StarBorder": a light runs round the page's main action. Off with reduced motion. */
export function StarBorder({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('sw-star', className)}>{children}</span>;
}
