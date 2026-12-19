import { cn } from '@/lib/utils';

interface StepProgressProps {
  step: number;
  total: number;
}

/** Segmented bar plus "Step 1 of 2". The bar is decoration; the text is what is read out. */
export function StepProgress({ step, total }: StepProgressProps) {
  return (
    <div>
      <div className="flex gap-1.5" aria-hidden="true">
        {Array.from({ length: total }, (_, index) => (
          <span
            key={index}
            className={cn(
              'h-1 flex-1 rounded-full transition-colors motion-reduce:transition-none',
              index < step ? 'bg-primary' : 'bg-border',
            )}
          />
        ))}
      </div>
      <p className="mt-2 text-xs font-medium text-muted-foreground">
        Step {step} of {total}
      </p>
    </div>
  );
}
