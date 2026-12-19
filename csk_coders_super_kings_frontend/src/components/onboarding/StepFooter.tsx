import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

interface StepFooterProps {
  onBack?: () => void;
  onSkip?: () => void;
  /** The main button. */
  children: ReactNode;
  disabled?: boolean;
}

/** Back · Skip for now · primary. Stacks full width on phones, primary on top. */
export function StepFooter({ onBack, onSkip, children, disabled }: StepFooterProps) {
  return (
    <div className="mt-8 flex flex-col-reverse gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
      {onBack && (
        <Button
          type="button"
          variant="outline"
          onClick={onBack}
          disabled={disabled}
          className="w-full sm:w-auto"
        >
          <span aria-hidden="true">←</span> Back
        </Button>
      )}
      <div className="flex flex-col-reverse gap-3 sm:ml-auto sm:flex-row sm:items-center">
        {onSkip && (
          <Button
            type="button"
            variant="ghost"
            onClick={onSkip}
            disabled={disabled}
            className="w-full text-muted-foreground sm:w-auto"
          >
            Skip for now
          </Button>
        )}
        {children}
      </div>
    </div>
  );
}
