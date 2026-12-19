import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** A suggested question. Clicking it asks it. */
export function QuestionChip({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cn(
        'min-h-10 rounded-full border border-border bg-card px-4 py-2 text-left text-[15px] font-medium text-primary',
        'transition-colors hover:border-primary hover:bg-primary/5 disabled:pointer-events-none disabled:opacity-60',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        className,
      )}
      {...props}
    />
  );
}
