import type { ReactNode } from 'react';
import { Save } from 'lucide-react';
import { Logo } from '@/components/common/Logo';
import { ONBOARDING_STEPS, type OnboardingStep } from '@/lib/onboardingOptions';
import { cn } from '@/lib/utils';
import { SetupProgress } from './SetupProgress';
import { StepList } from './StepList';

interface OnboardingLayoutProps {
  companyName: string;
  step: OnboardingStep;
  reached: OnboardingStep;
  completed: OnboardingStep[];
  onSelectStep: (step: OnboardingStep) => void;
  children: ReactNode;
  /** Wider content column (the data step shows five template cards in a row). */
  wide?: boolean;
}

/** Sidebar with progress and steps; under 1024px a top bar instead. */
export function OnboardingLayout({
  companyName,
  step,
  reached,
  completed,
  onSelectStep,
  children,
  wide = false,
}: OnboardingLayoutProps) {
  const stepTitle = ONBOARDING_STEPS[step - 1]?.title;
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[304px_minmax(0,1fr)]">
      {/* Desktop sidebar */}
      <aside className="hidden bg-[#20212B] text-white lg:block">
        <div className="sticky top-0 flex h-screen flex-col gap-6 overflow-y-auto p-6">
          <div>
            <Logo tone="light" />
            <p className="mt-1 pl-[42px] text-xs text-white/60">SaaS spend, under control</p>
          </div>
          <div className="rounded-2xl bg-white/5 p-4">
            <SetupProgress
              variant="ring"
              completedCount={completed.length}
              heading={
                <>
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-white/60">
                    Setting up
                  </p>
                  <p className="truncate font-heading text-xl font-bold text-white">
                    {companyName}
                  </p>
                </>
              }
            />
          </div>
          <nav aria-label="Setup progress">
            <StepList
              step={step}
              reached={reached}
              completed={completed}
              onSelect={onSelectStep}
              dark
            />
          </nav>
          <p className="mt-auto flex items-start gap-3 rounded-2xl bg-white/5 p-4 text-xs leading-relaxed text-white/70">
            <Save className="mt-0.5 size-4 shrink-0 text-[#fed7a5]" aria-hidden="true" />
            <span>Progress is saved after every step. Leave and come back any time.</span>
          </p>
        </div>
      </aside>

      {/* Phone and tablet top bar */}
      <div className="border-b border-border bg-card px-4 py-3 lg:hidden">
        <div className="mx-auto grid max-w-[720px] gap-2">
          <div className="flex items-center justify-between gap-3">
            <Logo />
            <p className="min-w-0 truncate text-right text-xs text-muted-foreground">
              Setting up <span className="font-semibold text-foreground">{companyName}</span>
            </p>
          </div>
          <SetupProgress completedCount={completed.length} />
          <p className="text-xs font-semibold text-foreground">
            Step {step} of 4 · {stepTitle}
          </p>
        </div>
      </div>

      <main className="min-w-0 px-4 py-8 sm:px-8 sm:py-12 lg:px-12">
        <div className={cn('mx-auto w-full', wide ? 'max-w-[1080px]' : 'max-w-[720px]')}>
          {children}
        </div>
      </main>
    </div>
  );
}
