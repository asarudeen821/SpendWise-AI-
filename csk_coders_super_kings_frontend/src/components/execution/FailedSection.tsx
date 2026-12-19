import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import type { TaskDetail } from '@/api/execution';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { useAssignees, useMakeManual, useRetryTask } from '@/hooks/useExecution';
import { useSession } from '@/hooks/useSession';

interface FailedSectionProps {
  task: TaskDetail;
  /** Procurement, an owner or an admin can try again, do it themselves or give it to a person. */
  canArrange: boolean;
}

/** A failed task: the vendor's error in plain words, and the ways forward. */
export function FailedSection({ task, canArrange }: FailedSectionProps) {
  const [choosing, setChoosing] = useState(false);
  const [userId, setUserId] = useState('');
  const people = useAssignees(choosing);
  const retry = useRetryTask();
  const manual = useMakeManual();
  const { user } = useSession();

  const chosen = people.data?.items.find((p) => p.id === userId);

  return (
    <section aria-labelledby="failed-title" className="mt-5 grid gap-3 border-t border-border pt-4">
      <h3 id="failed-title" className="sr-only">
        Why it failed
      </h3>
      <div
        role="alert"
        className="flex gap-2 rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger"
      >
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p className="font-medium leading-snug">
          {task.error?.message ?? 'The vendor could not make this change.'}
          {task.error?.code ? (
            <span className="block text-xs font-normal">Vendor error {task.error.code}</span>
          ) : null}
        </p>
      </div>

      {canArrange ? (
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            {task.mode === 'API' ? (
              <Button type="button" disabled={retry.isPending} onClick={() => retry.mutate(task)}>
                {retry.isPending ? 'Trying…' : 'Try again'}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              aria-expanded={choosing}
              onClick={() => setChoosing((open) => !open)}
            >
              Give it to a person
            </Button>
            {user ? (
              <Button
                type="button"
                variant="outline"
                disabled={manual.isPending}
                onClick={() =>
                  manual.mutate({ task, userId: user.id, name: user.name, self: true })
                }
              >
                Do it myself
              </Button>
            ) : null}
          </div>

          {choosing ? (
            <div className="grid gap-2 rounded-control border border-border p-3">
              <label htmlFor={`assignee-${task.id}`} className="text-sm font-medium">
                Who should do it?
              </label>
              <NativeSelect
                id={`assignee-${task.id}`}
                value={userId}
                disabled={people.isPending}
                onChange={(e) => setUserId(e.target.value)}
              >
                <option value="">{people.isPending ? 'Loading people…' : 'Choose a person'}</option>
                {people.data?.items.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
              {people.isError ? (
                <p role="alert" className="text-xs font-medium text-danger">
                  We couldn&apos;t load your people.{' '}
                  <button type="button" className="underline" onClick={() => void people.refetch()}>
                    Try again
                  </button>
                </p>
              ) : null}
              <Button
                type="button"
                disabled={!chosen || manual.isPending}
                onClick={() =>
                  chosen &&
                  manual.mutate(
                    { task, userId: chosen.id, name: chosen.name },
                    { onSuccess: () => setChoosing(false) },
                  )
                }
              >
                {manual.isPending ? 'Giving…' : 'Give it to them'}
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Procurement, an owner or an admin can try this again or give it to a person.
        </p>
      )}

      <p className="text-xs font-medium text-muted-foreground">
        {task.notice ?? 'Failed tasks never count towards savings.'}
      </p>
    </section>
  );
}
