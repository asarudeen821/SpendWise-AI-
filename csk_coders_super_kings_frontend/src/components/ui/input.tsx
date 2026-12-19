import * as React from 'react';
import { DateField } from '@/components/ui/date-picker';
import { cn } from '@/lib/utils';

/** Pass one element to several refs (the caller's, e.g. a form library's, and our own). */
function mergeRefs<T>(...refs: (React.Ref<T> | undefined)[]) {
  return (value: T | null) => {
    for (const ref of refs) {
      if (typeof ref === 'function') ref(value);
      else if (ref) (ref as React.MutableRefObject<T | null>).current = value;
    }
  };
}

/** Text box. A date box (type="date") also gets a calendar button: see date-picker.tsx. */
const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => {
    const ownRef = React.useRef<HTMLInputElement | null>(null);
    const merged = React.useMemo(() => mergeRefs(ref, ownRef), [ref]);

    const input = (
      <input
        ref={type === 'date' ? merged : ref}
        type={type}
        className={cn(
          'sw-field flex h-11 w-full rounded-control border border-input bg-card px-3 text-base text-foreground sm:text-sm',
          'placeholder:text-muted-foreground/70',
          'focus-visible:outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25',
          'aria-[invalid=true]:border-danger aria-[invalid=true]:focus-visible:ring-danger/25',
          'disabled:cursor-not-allowed disabled:opacity-60',
          className,
        )}
        {...props}
      />
    );

    if (type !== 'date') return input;
    return (
      <DateField input={input} inputRef={ownRef} disabled={props.disabled || props.readOnly} />
    );
  },
);
Input.displayName = 'Input';

export { Input };
