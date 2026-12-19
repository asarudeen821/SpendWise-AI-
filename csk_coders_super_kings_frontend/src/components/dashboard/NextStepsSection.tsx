import { motion, useReducedMotion } from 'framer-motion';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ChecklistItem, NextStep, NextStepTag, NextStepsResponse } from '@/api/dashboard';
import { InlineError } from '@/components/common/InlineError';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { Role } from '@/api/auth';
import { paths } from '@/lib/paths';
import { canApprove } from '@/lib/roles';
import { cn } from '@/lib/utils';
import { GrowBar } from './DashBars';
import { DASH_BACK, MotionCard, useRise } from './dashMotion';
import { textLink } from './links';

const TAG: Record<NextStepTag, { label: string; className: string }> = {
  due_today: { label: 'Due today', className: 'bg-danger-soft text-danger' },
  due_tomorrow: { label: 'Due tomorrow', className: 'bg-danger-soft text-danger' },
  due_soon: { label: 'Due soon', className: 'bg-danger-soft text-danger' },
  waiting: { label: 'Waiting on you', className: 'bg-warning-soft text-warning' },
  new: { label: 'New', className: 'bg-primary/10 text-primary' },
};

interface SectionProps {
  slug: string;
  role: Role;
  data: NextStepsResponse | undefined;
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
}

/** "Your next steps" (3 action rows) beside the "Getting started" checklist. */
export function NextStepsSection({ slug, role, data, isPending, isError, onRetry }: SectionProps) {
  if (isError) {
    return (
      <div className="lg:col-span-2">
        <InlineError message="We couldn't load your next steps." onRetry={onRetry} />
      </div>
    );
  }
  if (isPending || !data) return <NextStepsSkeleton />;

  return (
    <>
      <NextStepsCard>
        <h2 id="steps-title" className="font-semibold">
          Your next steps
        </h2>
        {data.steps.length === 0 ? (
          <div className="mt-4 text-muted-foreground">
            <p>You're up to date. Nothing needs you right now.</p>
            <Link
              to={paths.companyPage(slug, 'savings-ideas')}
              className={`${textLink} mt-2 inline-block`}
            >
              See savings ideas
            </Link>
          </div>
        ) : (
          <ul className="mt-3">
            {data.steps.map((step, index) => (
              <StepRow key={step.id} step={step} slug={slug} role={role} index={index} />
            ))}
          </ul>
        )}
      </NextStepsCard>
      <GettingStarted items={data.gettingStarted} slug={slug} />
    </>
  );
}

/** The "Your next steps" card, rising in first (looks only). */
function NextStepsCard({ children }: { children: ReactNode }) {
  const rise = useRise();
  return (
    <MotionCard
      className="sw-rise sw-steps p-5"
      role="region"
      aria-labelledby="steps-title"
      {...rise(5)}
    >
      {children}
    </MotionCard>
  );
}

function StepRow({
  step,
  slug,
  role,
  index,
}: {
  step: NextStep;
  slug: string;
  role: Role;
  index: number;
}) {
  const reduce = useReducedMotion();
  const tag = TAG[step.tag];
  // Hide what this role can't do instead of showing a dead button
  const showAction = step.needs === 'view' || canApprove(role);
  return (
    <motion.li
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? 0 : 0.45, ease: DASH_BACK, delay: 0.14 + index * 0.05 }}
      className="sw-step-row flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border-b border-border px-2 py-3 text-sm last:border-b-0"
    >
      <span className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-semibold', tag.className)}>
        {tag.label}
      </span>
      <span className="min-w-[180px] flex-1">{step.text}</span>
      {showAction && (
        <Link to={paths.companyPage(slug, step.page)} className={`${textLink} text-xs`}>
          {step.actionLabel}
        </Link>
      )}
    </motion.li>
  );
}

function GettingStarted({ items, slug }: { items: ChecklistItem[]; slug: string }) {
  const done = items.filter((i) => i.done).length;
  const rise = useRise();
  return (
    <MotionCard
      className="sw-rise sw-started p-5"
      role="region"
      aria-labelledby="started-title"
      {...rise(6)}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="started-title" className="font-semibold">
          Getting started
        </h2>
        <span className="text-xs text-muted-foreground">
          {done} of {items.length}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Getting started progress"
        aria-valuemin={0}
        aria-valuemax={items.length}
        aria-valuenow={done}
        className="sw-track sw-hatch mt-3 h-2 overflow-hidden rounded-full"
      >
        <GrowBar
          pct={items.length ? (done / items.length) * 100 : 0}
          className="sw-fill sw-fill--success block h-full rounded-full bg-success"
        />
      </div>
      <ul className="mt-4 grid gap-3">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-2.5 text-sm">
            {item.done ? (
              <>
                <span
                  aria-hidden="true"
                  className="grid size-4 place-items-center rounded-full bg-success text-white"
                >
                  <Check className="size-3" strokeWidth={3} />
                </span>
                <span className="text-muted-foreground line-through">{item.label}</span>
                <span className="sr-only">(done)</span>
              </>
            ) : (
              <>
                <span aria-hidden="true" className="size-4 rounded-full border border-input" />
                <Link
                  to={paths.companyPage(slug, item.page)}
                  className="rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {item.label}
                </Link>
              </>
            )}
          </li>
        ))}
      </ul>
    </MotionCard>
  );
}

export function NextStepsSkeleton() {
  return (
    <>
      <Card className="p-5" aria-hidden="true">
        <Skeleton className="h-4 w-32" />
        <div className="mt-4 grid gap-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-6" />
          ))}
        </div>
      </Card>
      <Card className="p-5" aria-hidden="true">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-4 h-1.5" />
        <div className="mt-4 grid gap-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-4 w-40" />
          ))}
        </div>
      </Card>
    </>
  );
}
