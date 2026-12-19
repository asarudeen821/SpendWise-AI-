import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const TONES = {
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
} as const;

interface FormErrorProps {
  children: ReactNode;
  /** danger = something failed; warning = a notice, e.g. "Your sign-in took too long". */
  tone?: keyof typeof TONES;
  className?: string;
}

/**
 * Inline form message. The live region is always in the page and only its text changes,
 * so screen readers reliably announce each new message.
 */
export function FormError({ children, tone = 'danger', className }: FormErrorProps) {
  return (
    <div role="alert" aria-live="assertive" aria-atomic="true">
      {children ? (
        <p
          className={cn('rounded-control px-3 py-2.5 text-sm font-medium', TONES[tone], className)}
        >
          {children}
        </p>
      ) : null}
    </div>
  );
}
