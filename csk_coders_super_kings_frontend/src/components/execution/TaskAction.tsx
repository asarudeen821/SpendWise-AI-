import type { ExecutionTask } from '@/api/execution';
import type { Role } from '@/api/auth';
import { Button } from '@/components/ui/button';
import { canWorkOnTask } from '@/lib/roles';
import { rowAction } from './labels';

export interface TaskListProps {
  items: ExecutionTask[];
  selectedId: string | null;
  role: Role;
  userId: string | null;
  /** A request is running; the buttons wait for it. */
  busy: boolean;
  onSelect: (task: ExecutionTask) => void;
  onStart: (task: ExecutionTask) => void;
}

/** The one action on a row: Start, See steps, Verify, View proof or Fix. */
export function TaskAction({
  task,
  role,
  userId,
  busy,
  onSelect,
  onStart,
}: Pick<TaskListProps, 'role' | 'userId' | 'busy' | 'onSelect' | 'onStart'> & {
  task: ExecutionTask;
}) {
  const canStart = canWorkOnTask(role, task.assignee?.id ?? null, userId);
  const label = rowAction(task, canStart);
  return (
    <Button
      type="button"
      size="sm"
      variant={label === 'Verify' || label === 'Start' ? 'default' : 'outline'}
      disabled={busy && label === 'Start'}
      aria-label={`${label}: ${task.code}`}
      className="w-full md:w-auto"
      onClick={(e) => {
        e.stopPropagation();
        if (label === 'Start') onStart(task);
        else onSelect(task);
      }}
    >
      {label}
    </Button>
  );
}
