import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { MODE_LABEL, savingOf } from './labels';
import { StatusPill } from './StatusPill';
import { TaskAction, type TaskListProps } from './TaskAction';

/** Under 768px the table becomes one card per task. */
export function TaskCards(props: TaskListProps) {
  const { items, selectedId, onSelect } = props;
  return (
    <ul className="grid gap-3">
      {items.map((task) => (
        <li key={task.id}>
          <Card
            className={cn(
              'grid gap-3 p-4',
              task.id === selectedId && 'border-primary/50 ring-1 ring-primary/30',
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">{task.code}</p>
                <button
                  type="button"
                  onClick={() => onSelect(task)}
                  className="mt-0.5 rounded-sm text-left font-semibold leading-snug focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {task.title}
                </button>
                {task.approval ? (
                  <p className="mt-0.5 text-xs text-muted-foreground">From {task.approval.code}</p>
                ) : null}
              </div>
              <StatusPill status={task.status} />
            </div>
            <dl className="grid grid-cols-2 gap-3">
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Done by</dt>
                <dd className="text-sm">
                  <span
                    className={cn('font-semibold', task.doneBy.mode === 'API' && 'text-primary')}
                  >
                    {MODE_LABEL[task.doneBy.mode]}
                  </span>
                  <span className="block text-xs text-muted-foreground">{task.doneBy.detail}</span>
                </dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Saving a year</dt>
                <dd
                  className={cn(
                    'font-semibold tabular-nums',
                    task.status === 'FAILED' ? 'text-muted-foreground' : 'text-success',
                  )}
                >
                  {savingOf(task)}
                </dd>
              </div>
            </dl>
            <TaskAction {...props} task={task} />
          </Card>
        </li>
      ))}
    </ul>
  );
}
