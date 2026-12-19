import { Check } from 'lucide-react';
import { ONBOARDING_STEPS, type OnboardingStep } from '@/lib/onboardingOptions';
import { cn } from '@/lib/utils';

interface StepListProps {
  /** Step on screen. */
  step: OnboardingStep;
  /** Furthest step the company has reached; anything up to it can be opened. */
  reached: OnboardingStep;
  completed: OnboardingStep[];
  onSelect: (step: OnboardingStep) => void;
  /** On the dark sidebar. */
  dark?: boolean;
}

/** Sidebar list. Finished steps get a tick and can be clicked to go back. */
export function StepList({ step, reached, completed, onSelect, dark = false }: StepListProps) {
  return (
    <ol aria-label="Setup steps" className="grid gap-1">
      {ONBOARDING_STEPS.map((item) => {
        const done = completed.includes(item.step);
        const current = item.step === step;
        const open = !current && item.step <= reached;
        const body = (
          <>
            <span
              aria-hidden="true"
              className={cn(
                'grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold',
                current
                  ? dark
                    ? 'bg-[#6e4848] text-white'
                    : 'bg-primary text-primary-foreground'
                  : done
                    ? dark
                      ? 'bg-emerald-500 text-white'
                      : 'bg-success text-white'
                    : dark
                      ? 'bg-transparent text-white/70 ring-1 ring-white/25'
                      : 'bg-background text-muted-foreground ring-1 ring-border',
              )}
            >
              {done && !current ? <Check className="size-3.5" strokeWidth={3} /> : item.step}
            </span>
            <span className="grid min-w-0 gap-0.5 text-left">
              <span
                className={cn('text-sm font-semibold', dark ? 'text-white' : 'text-foreground')}
              >
                {item.title}
                {done && <span className="sr-only"> (done)</span>}
              </span>
              <span className={cn('text-xs', dark ? 'text-white/65' : 'text-muted-foreground')}>
                {item.detail}
              </span>
            </span>
          </>
        );
        const row = 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5';
        return (
          <li key={item.step}>
            {open ? (
              <button
                type="button"
                onClick={() => onSelect(item.step)}
                className={cn(
                  row,
                  'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  dark ? 'hover:bg-white/10' : 'hover:bg-background',
                )}
              >
                {body}
              </button>
            ) : (
              <div
                aria-current={current ? 'step' : undefined}
                className={cn(
                  row,
                  current
                    ? dark
                      ? 'bg-white/10 ring-1 ring-white/15'
                      : 'bg-primary/8'
                    : 'opacity-70',
                )}
              >
                {body}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
