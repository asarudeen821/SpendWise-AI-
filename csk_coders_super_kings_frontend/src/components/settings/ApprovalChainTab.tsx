import { ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import type { ApprovalChain } from '@/api/settings';
import { InlineError } from '@/components/common/InlineError';
import { ProfileSection as SettingsSection } from '@/components/profile/ProfileSection';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
  settingsErrorText,
  useApprovalChain,
  useSaveApprovalChain,
} from '@/hooks/useCompanySettings';
import { APPROVAL_STEPS, approvalPreview } from '@/lib/settings';
import { cn } from '@/lib/utils';

/** Who checks a change before it is applied, with a live preview of the path. */
export function ApprovalChainTab({ companyId }: { companyId: string }) {
  const chain = useApprovalChain(companyId);
  const save = useSaveApprovalChain(companyId);

  if (chain.isPending) return <ChainSkeleton />;
  if (!chain.data) {
    return (
      <InlineError
        message="We couldn't load the approval chain."
        onRetry={() => void chain.refetch()}
      />
    );
  }
  const current = chain.data;

  const toggle = (key: keyof ApprovalChain, on: boolean) => {
    const before = current;
    const next = { ...current, [key]: on };
    const label = APPROVAL_STEPS.find((s) => s.key === key)?.label ?? '';
    save.mutate(next, {
      onSuccess: () =>
        toast.success(
          on ? `${label} now approves changes` : `${label} no longer approves changes`,
          {
            action: {
              label: 'Undo',
              onClick: () =>
                save.mutate(before, {
                  onSuccess: () => toast.success('Approval chain put back'),
                  onError: (error) =>
                    toast.error(settingsErrorText(error, "We couldn't undo that. Try again.")),
                }),
            },
          },
        ),
      onError: (error) =>
        toast.error(settingsErrorText(error, "We couldn't save the approval chain. Try again.")),
    });
  };

  const steps = approvalPreview(current);
  const noChecks = steps.length === 2;

  return (
    <SettingsSection
      title="Approval chain"
      description="Who checks a change (cancel, downgrade, remove seats) before SpendWise applies it. Changes save straight away."
    >
      <ul className="grid divide-y divide-border">
        {APPROVAL_STEPS.map((step) => {
          const descId = `approval-${step.key}-desc`;
          const labelId = `approval-${step.key}-label`;
          return (
            <li key={step.key} className="flex items-start justify-between gap-4 py-4 first:pt-0">
              <div className="min-w-0">
                <p id={labelId} className="font-semibold">
                  {step.label}
                </p>
                <p id={descId} className="mt-0.5 text-sm text-muted-foreground">
                  {step.description}
                </p>
              </div>
              <Switch
                checked={current[step.key]}
                onCheckedChange={(on) => toggle(step.key, on)}
                aria-labelledby={labelId}
                aria-describedby={descId}
              />
            </li>
          );
        })}
      </ul>

      <div className="mt-5 rounded-control border border-border bg-background p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Preview
        </p>
        <ol
          className="mt-2 flex flex-wrap items-center gap-2 text-sm font-semibold"
          aria-label={`Preview: ${steps.join(', then ')}`}
          aria-live="polite"
        >
          {steps.map((s, i) => (
            <li key={s} className="flex items-center gap-2">
              {i > 0 && <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />}
              <span
                className={cn(
                  'rounded-full px-3 py-1',
                  i === 0 || i === steps.length - 1
                    ? 'bg-card text-foreground ring-1 ring-border'
                    : 'bg-primary/10 text-primary',
                )}
              >
                {s}
              </span>
            </li>
          ))}
        </ol>
        {noChecks && (
          <p className="mt-3 text-sm font-medium text-warning">
            With every step off, changes are applied without anyone checking them.
          </p>
        )}
      </div>
    </SettingsSection>
  );
}

function ChainSkeleton() {
  return (
    <div className="grid gap-4 rounded-card border border-border bg-card p-6">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center justify-between gap-4" aria-hidden="true">
          <div className="grid gap-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-3 w-64" />
          </div>
          <Skeleton className="h-7 w-12 rounded-full" />
        </div>
      ))}
      <span className="sr-only" role="status">
        Loading the approval chain
      </span>
    </div>
  );
}
