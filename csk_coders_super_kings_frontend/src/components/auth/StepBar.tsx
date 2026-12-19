import { cn } from '@/lib/utils';

/** Segmented bar from the design board. Decoration only; each heading says where you are. */
export function StepBar({ step, total }: { step: number; total: number }) {
  return (
    <div className="flex gap-1.5" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={cn('h-1 flex-1 rounded-full', i < step ? 'bg-primary' : 'bg-border')}
        />
      ))}
    </div>
  );
}
