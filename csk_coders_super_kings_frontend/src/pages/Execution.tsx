import { useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import type { ExecutionTask, TaskFilter } from '@/api/execution';
import { Drawer } from '@/components/common/Drawer';
import { EmptyState } from '@/components/common/EmptyState';
import { InlineError } from '@/components/common/InlineError';
import { ExecutionChips } from '@/components/execution/ExecutionChips';
import { ExecutionSkeleton } from '@/components/execution/ExecutionSkeleton';
import { readFilter } from '@/components/execution/labels';
import { StageTiles } from '@/components/execution/StageTiles';
import { TaskCards } from '@/components/execution/TaskCards';
import { TaskPanel } from '@/components/execution/TaskPanel';
import { TasksTable } from '@/components/execution/TasksTable';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useExecutionTasks, useSavingsStages, useStartTask } from '@/hooks/useExecution';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';

/** The task shown first: one that waits to be verified (it needs a person), else the top one. */
const firstToShow = (items: ExecutionTask[]) =>
  items.find((t) => t.status === 'DONE') ?? items[0] ?? null;

/** /m/:merchantSlug/execution: approved changes become tasks, and savings are verified here. */
export default function Execution() {
  const company = useOutletContext<Membership>();
  useDocumentTitle(`Execution · ${company.name}`);
  const { user } = useSession();
  const desktop = useIsDesktop();
  const sideBySide = useMediaQuery('(min-width: 1280px)');

  const [params, setParams] = useSearchParams();
  const filter = readFilter(params.get('status'));
  const setFilter = (next: TaskFilter | undefined) =>
    setParams(next ? { status: next } : {}, { replace: true });

  const tasks = useExecutionTasks(filter);
  const stages = useSavingsStages();
  const start = useStartTask();

  const [pickedId, setPickedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const items = tasks.data?.items ?? [];
  // Beside the list there is always a task to look at; on a phone nothing opens until one is tapped
  const selected = items.find((t) => t.id === pickedId) ?? (sideBySide ? firstToShow(items) : null);
  // Keep the task shown first in place, so verifying it doesn't swap the panel for another task
  // (adjusted while rendering, once: the guard stops it as soon as a task is picked)
  if (sideBySide && pickedId === null && selected) setPickedId(selected.id);
  const pick = (task: ExecutionTask) => {
    setPickedId(task.id);
    setDrawerOpen(true);
  };

  const list = {
    items,
    selectedId: selected?.id ?? null,
    role: company.role,
    userId: user?.id ?? null,
    busy: start.isPending,
    onSelect: pick,
    onStart: (task: ExecutionTask) => {
      setPickedId(task.id);
      start.mutate(task);
    },
  };
  const panel = selected ? (
    <TaskPanel key={selected.id} task={selected} role={company.role} userId={user?.id ?? null} />
  ) : null;

  const failed = tasks.isError || stages.isError;
  const loading = !failed && (!tasks.data || !stages.data);

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="font-heading text-[28px] font-semibold leading-tight">Execution</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Approved changes become tasks here. SpendWise makes the change through the vendor&apos;s
          API where it can; everything else goes to a named person. A saving only counts as realised
          after we check the vendor and your licence records, and there is proof of the lower bill.
        </p>
      </div>

      {failed ? (
        <InlineError
          message="We couldn't load your execution tasks."
          onRetry={() => {
            void tasks.refetch();
            void stages.refetch();
          }}
        />
      ) : loading || !tasks.data || !stages.data ? (
        <ExecutionSkeleton desktop={desktop} />
      ) : (
        <>
          <StageTiles stages={stages.data} />
          <ExecutionChips filter={filter} counts={tasks.data.counts} onFilter={setFilter} />

          {items.length === 0 ? (
            <Card>
              {filter ? (
                <EmptyState
                  title="No tasks here"
                  body="No task is in this group right now."
                  action={
                    <Button variant="outline" onClick={() => setFilter(undefined)}>
                      Show all tasks
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  title="No tasks yet"
                  body="When an idea is approved by everyone in your chain, it becomes a task here."
                  action={
                    <Button asChild>
                      <Link to={paths.companyPage(company.slug, 'approvals')}>Go to approvals</Link>
                    </Button>
                  }
                />
              )}
            </Card>
          ) : (
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
              {desktop ? <TasksTable {...list} /> : <TaskCards {...list} />}
              {sideBySide ? (
                panel ? (
                  <Card
                    role="region"
                    aria-label={`Task ${selected?.code ?? ''}`}
                    className="p-5 xl:sticky xl:top-4"
                  >
                    {panel}
                  </Card>
                ) : null
              ) : (
                <Drawer
                  open={drawerOpen && panel !== null}
                  onClose={() => setDrawerOpen(false)}
                  title={selected ? `Task ${selected.code}` : 'Task'}
                  side="right"
                >
                  <div className="p-4">{panel}</div>
                </Drawer>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
