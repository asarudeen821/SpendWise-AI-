import type { ApprovalStep } from '@/api/approvals';
import { cn } from '@/lib/utils';

const BAR = { done: 'bg-success', current: 'bg-warning', next: 'bg-border' } as const;

/** Suggested → App owner → Finance → Procurement → Done. Green is done, amber is now, grey is next. */
export function ApprovalSteps({ steps }: { steps: ApprovalStep[] }) {
  return (
    <ol aria-label="Where this is" className="grid grid-cols-5 gap-1.5">
      {steps.map((s) => (
        <li
          key={s.key}
          aria-current={s.state === 'current' ? 'step' : undefined}
          className="min-w-0"
        >
          <span aria-hidden="true" className={cn('block h-1.5 rounded-full', BAR[s.state])} />
          <span className="mt-1.5 block truncate text-xs font-semibold">{s.label}</span>
          <span
            className={cn(
              'block truncate text-[11px]',
              s.state === 'current' ? 'font-medium text-warning' : 'text-muted-foreground',
            )}
          >
            {s.state === 'done'
              ? 'Done'
              : s.state === 'current'
                ? `${s.person ?? 'Now'}${s.isYou ? ' (you)' : ''}`
                : 'Next'}
          </span>
        </li>
      ))}
    </ol>
  );
}
