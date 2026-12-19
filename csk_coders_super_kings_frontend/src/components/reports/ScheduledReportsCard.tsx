import { CalendarClock, Plus, Send, Users } from 'lucide-react';
import { useState } from 'react';
import type { ScheduledReport } from '@/api/reports';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useRunReport } from '@/hooks/useReports';
import { formatDate } from '@/lib/formatDate';
import { describeSchedule } from '@/lib/cronText';
import { formatLabel } from './labels';
import { NewReportDialog } from './NewReportDialog';

/** "Priya N., Kavya L. and 2 more" */
function recipientsText(list: string[]) {
  if (list.length <= 2) return list.join(', ');
  return `${list.slice(0, 2).join(', ')} and ${list.length - 2} more`;
}

export function ScheduledReportsSkeleton() {
  return (
    <Card className="grid gap-3 p-5">
      <Skeleton className="h-6 w-60" />
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-16" />
      ))}
    </Card>
  );
}

/** "Reports sent automatically": name, schedule, recipients, format, and "Get it now". */
export function ScheduledReportsCard({
  items,
  canManage,
  userEmail,
}: {
  items: ScheduledReport[];
  canManage: boolean;
  userEmail?: string;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const run = useRunReport();
  const runningId = run.isPending ? run.variables?.id : undefined;

  const newButton = canManage ? (
    <Button size="sm" onClick={() => setDialogOpen(true)}>
      <Plus aria-hidden="true" />
      New report
    </Button>
  ) : null;

  return (
    <Card role="region" aria-labelledby="scheduled-heading" className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-[12rem] flex-1">
          <h2 id="scheduled-heading" className="font-heading text-lg font-semibold">
            Reports sent automatically
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Made from the latest data each time and emailed for you.
          </p>
        </div>
        {items.length > 0 && newButton}
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="No reports yet"
          body={
            canManage
              ? 'Send a spend summary or renewals list to your team every week or month.'
              : 'An owner, admin or finance person can set up reports for the company.'
          }
          action={newButton}
        />
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {items.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                  {r.name}
                  <span className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                    {formatLabel(r.format)}
                  </span>
                </p>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
                  {r.whatLabel} · {describeSchedule(r.cron, r.schedule)} ·{' '}
                  {r.nextRunAt ? `next ${formatDate(r.nextRunAt)}` : 'Not booked yet'}
                </p>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Users className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="sr-only">Sent to </span>
                  {recipientsText(r.recipients)}
                </p>
              </div>
              {canManage && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => run.mutate(r)}
                  disabled={runningId === r.id}
                >
                  <Send aria-hidden="true" />
                  {runningId === r.id ? 'Sending…' : 'Get it now'}
                  <span className="sr-only">: {r.name}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {canManage && (
        <NewReportDialog open={dialogOpen} onOpenChange={setDialogOpen} defaultEmail={userEmail} />
      )}
    </Card>
  );
}
