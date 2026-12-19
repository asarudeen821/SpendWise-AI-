import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * A real <select> styled like Input. Accessible by default and opens the phone's own
 * picker on mobile, which suits short lists like company size and country.
 */
const NativeSelect = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <div className="relative">
    <select
      ref={ref}
      className={cn(
        'sw-field flex h-11 w-full cursor-pointer appearance-none rounded-control border border-input bg-card pl-3 pr-10 text-base text-foreground sm:text-sm',
        'focus-visible:outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25',
        'aria-[invalid=true]:border-danger aria-[invalid=true]:focus-visible:ring-danger/25',
        'disabled:cursor-not-allowed disabled:opacity-60',
        className,
      )}
      {...props}
    >
      {children}
    </select>
    <ChevronDown
      className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      aria-hidden="true"
    />
  </div>
));
NativeSelect.displayName = 'NativeSelect';

export { NativeSelect };
