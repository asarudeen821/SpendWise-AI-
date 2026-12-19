import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface InlineErrorProps {
  message: string;
  onRetry: () => void;
  className?: string;
}

/** Something failed to load: say so in place, in plain words, with "Try again". */
export function InlineError({ message, onRetry, className }: InlineErrorProps) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-control border border-danger/30 bg-danger-soft p-3 text-danger',
        className,
      )}
    >
      <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 font-medium">{message}</p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
