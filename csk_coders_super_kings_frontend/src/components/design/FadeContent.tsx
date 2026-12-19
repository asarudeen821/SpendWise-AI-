import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** Redesign "FadeContent": the content fades up into place when it first shows. */
export function FadeContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('sw-fade', className)} {...props} />;
}
