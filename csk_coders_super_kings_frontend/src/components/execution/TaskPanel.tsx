import { Check, X } from 'lucide-react';
import type { Role } from '@/api/auth';
import type { ExecutionTask, TaskDetail, TaskStep } from '@/api/execution';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useExecutionTask, useFinishTask, useStartTask } from '@/hooks/useExecution';
import { canArrangeTask, canAttachProof, canVerifyTask, canWorkOnTask } from '@/lib/roles';
import { cn } from '@/lib/utils';
import { FailedSection } from './FailedSection';
import { KIND_LABEL, stepLine } from './labels';
import { StatusPill } from './StatusPill';
import { VerifySection } from './VerifySection';

/** A round marker: a tick when done, a dot where we are, a cross when it failed. */
function StepMarker({ state }: { state: TaskStep['state'] }) {
  const base = 'mt-0.5 grid size-5 shrink-0 place-items-center rounded-full';
  if (state === 'done') {
    return (
      <span className={cn(base, 'bg-success text-white')} aria-hidden="true">
        <Check className="size-3" strokeWidth={3} />
      </span>
    );
  }
  if (state === 'failed') {
    return (
      <span className={cn(base, 'bg-danger text-white')} aria-hidden="true">
        <X className="size-3" strokeWidth={3} />
      </span>
    );
  }
  if (state === 'current') {
    return (
      <span className={cn(base, 'bg-primary text-white')} aria-hidden="true">
        <span className="size-1.5 rounded-full bg-white" />
      </span>
    );
  }
  return <span className={cn(base, 'border-2 border-border bg-card')} aria-hidden="true" />;
}

const STATE_TEXT: Record<TaskStep['state'], string> = {
  done: 'done',
  current: 'now',
  failed: 'failed',
  todo: 'not yet',
};

function Steps({ task, detail }: { task: ExecutionTask; detail: TaskDetail }) {
  return (
    <ol aria-label="Steps" className="mt-4 grid gap-3">
      {detail.steps.map((step) => {
        const line = stepLine(step, task);
        return (
          <li key={step.key} className="flex gap-3">
            <StepMarker state={step.state} />
            <div className="min-w-0">
              <p className="text-sm font-semibold leading-snug">
                {step.label}
                <span className="sr-only"> ({STATE_TEXT[step.state]})</span>
              </p>
              {line ? <p className="text-xs leading-snug text-muted-foreground">{line}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

interface TaskPanelProps {
  task: ExecutionTask;
  role: Role;
  userId: string | null;
}

/** The selected task: its steps, and what its status lets you do next. */
export function TaskPanel({ task, role, userId }: TaskPanelProps) {
  const query = useExecutionTask(task.id);
  const start = useStartTask();
  const finish = useFinishTask();
  const detail = query.data;

  // The list already knows the headline; the steps and proof come from the task itself
  const current: ExecutionTask = detail ?? task;
  const assigneeId = current.assignee?.id ?? null;
  const canWork = canWorkOnTask(role, assigneeId, userId);

  return (
    <div className="grid gap-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">
            {current.code}
            {current.approval ? ` · ${current.approval.code}` : ''}
          </p>
          <h2 className="mt-1 font-heading text-lg font-semibold leading-snug">{current.title}</h2>
        </div>
      </div>
      <div className="mt-2">
        <StatusPill status={current.status} />
      </div>

      {query.isError ? (
        <InlineError
          className="mt-4"
          message="We couldn't load this task."
          onRetry={() => void query.refetch()}
        />
      ) : !detail ? (
        <div className="mt-4 grid gap-3" aria-busy="true" aria-label="Loading steps">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-3/4" />
        </div>
      ) : (
        <>
          <Steps task={current} detail={detail} />

          {detail.status === 'DONE' ? (
            <VerifySection
              key={detail.id}
              task={detail}
              canAttach={canAttachProof(role, assigneeId, userId)}
              canVerify={canVerifyTask(role)}
            />
          ) : null}

          {detail.status === 'FAILED' ? (
            <FailedSection key={detail.id} task={detail} canArrange={canArrangeTask(role)} />
          ) : null}

          {detail.status === 'VERIFIED' ? (
            <section
              aria-labelledby="proof-title"
              className="mt-5 grid gap-2 border-t border-border pt-4"
            >
              <h3 id="proof-title" className="text-sm font-semibold">
                Counts as realised
              </h3>
              <p className="text-sm">
                <span className="font-heading text-xl font-semibold text-success">
                  {detail.realisedAmountFormatted ?? detail.amountFormatted}
                </span>{' '}
                <span className="text-muted-foreground">a year, checked and backed by proof</span>
              </p>
              <ul aria-label="Proof" className="grid gap-1.5">
                {detail.evidence.map((e) => (
                  <li key={e.id} className="text-sm">
                    <a
                      href={e.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      View proof: {e.fileName}
                    </a>
                    <span className="text-xs text-muted-foreground"> · {KIND_LABEL[e.kind]}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {detail.status === 'TODO' || detail.status === 'IN_PROGRESS' ? (
            <section aria-label="Next step" className="mt-5 grid gap-2 border-t border-border pt-4">
              {canWork ? (
                detail.status === 'TODO' ? (
                  <Button
                    type="button"
                    disabled={start.isPending}
                    onClick={() => start.mutate(detail)}
                  >
                    {start.isPending ? 'Starting…' : 'Start'}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={finish.isPending}
                    onClick={() => finish.mutate(detail)}
                  >
                    {finish.isPending ? 'Saving…' : 'Mark as done'}
                  </Button>
                )
              ) : (
                <p className="text-sm text-muted-foreground">
                  {detail.assignee
                    ? `${detail.assignee.name} will make this change. You can check it once it is done.`
                    : 'It waits for someone to take it on.'}
                </p>
              )}
              {detail.mode !== 'MANUAL' && detail.status === 'TODO' ? (
                <p className="text-xs text-muted-foreground">
                  The vendor API runs this on its own, usually within a few minutes.
                </p>
              ) : null}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
