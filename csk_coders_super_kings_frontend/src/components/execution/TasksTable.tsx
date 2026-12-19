import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { MODE_LABEL, savingOf } from './labels';
import { StatusPill } from './StatusPill';
import { TaskAction, type TaskListProps } from './TaskAction';

const HEAD = 'px-4 py-3 text-left text-xs font-semibold text-muted-foreground';

/** From 768px: one row per task. Click a row to see its steps. */
export function TasksTable(props: TaskListProps) {
  const { items, selectedId, onSelect } = props;
  return (
    <Card className="overflow-x-auto">
      <table className="w-full min-w-[780px] border-collapse text-sm">
        <caption className="sr-only">
          Tasks: what changes, who does it, its status, the saving a year and the next action
        </caption>
        <thead className="bg-background/70">
          <tr>
            <th scope="col" className={HEAD}>
              Task
            </th>
            <th scope="col" className={cn(HEAD, 'min-w-[220px]')}>
              What changes
            </th>
            <th scope="col" className={cn(HEAD, 'min-w-[150px]')}>
              Done by
            </th>
            <th scope="col" className={HEAD}>
              Status
            </th>
            <th scope="col" className={cn(HEAD, 'text-right')}>
              Saving a year
            </th>
            <th scope="col" className={HEAD}>
              <span className="sr-only">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((task) => {
            const selected = task.id === selectedId;
            return (
              <tr
                key={task.id}
                aria-selected={selected}
                onClick={() => onSelect(task)}
                className={cn(
                  'cursor-pointer border-t border-border align-top transition-colors hover:bg-background/60',
                  selected && 'bg-primary/5',
                )}
              >
                <th
                  scope="row"
                  className="whitespace-nowrap px-4 py-3 text-left text-xs font-medium text-muted-foreground"
                >
                  {task.code}
                </th>
                <td className="px-4 py-3">
                  <p className="font-semibold leading-snug">{task.title}</p>
                  {task.approval ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      From {task.approval.code}
                    </p>
                  ) : null}
                </td>
                <td className="px-4 py-3">
                  <p
                    className={cn(
                      'text-xs font-semibold',
                      task.doneBy.mode === 'API' ? 'text-primary' : 'text-foreground',
                    )}
                  >
                    {MODE_LABEL[task.doneBy.mode]}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{task.doneBy.detail}</p>
                </td>
                <td className="px-4 py-3">
                  <StatusPill status={task.status} />
                </td>
                <td
                  className={cn(
                    'whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums',
                    task.status === 'FAILED' ? 'text-muted-foreground' : 'text-success',
                  )}
                >
                  {savingOf(task)}
                </td>
                <td className="px-4 py-3">
                  <TaskAction {...props} task={task} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
