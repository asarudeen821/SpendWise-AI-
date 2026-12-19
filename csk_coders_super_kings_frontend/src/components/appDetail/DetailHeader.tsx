import { FileText, Lightbulb } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { SubscriptionDetail } from '@/api/subscriptionDetail';
import { DetailEdits, STATUS_LABEL } from '@/components/appDetail/DetailEdits';
import { AppTile } from '@/components/subscriptions/parts';
import { Button } from '@/components/ui/button';
import { useSubscriptionOptions } from '@/hooks/useSubscriptions';
import { formatDate } from '@/lib/formatDate';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';

interface Props {
  app: SubscriptionDetail;
  slug: string;
  canEdit: boolean;
  /** May change the owner, department and status too, not just the renewal date. */
  canEditAll: boolean;
}

const STATUS_TONE = {
  active: 'bg-success/10 text-success',
  cancelling: 'bg-warning/10 text-warning',
  cancelled: 'bg-slate-100 text-muted-foreground',
} as const;

const jump = (id: string) => () =>
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

export function DetailHeader({ app, slug, canEdit, canEditAll }: Props) {
  const options = useSubscriptionOptions();
  const days = app.renewsInDays;
  const soon = days !== null && days >= 0 && days < 30;

  return (
    <header className="grid gap-4">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link
          to={paths.companyPage(slug, 'subscriptions')}
          className="rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Subscriptions
        </Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page" className="font-medium text-foreground">
          {app.name}
        </span>
      </nav>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <AppTile name={app.name} />
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 font-heading text-[26px] font-semibold leading-tight">
              {app.name}
              <span
                className={cn(
                  'rounded-full px-2.5 py-1 font-sans text-xs font-semibold',
                  STATUS_TONE[app.status],
                )}
              >
                <span className="sr-only">Status: </span>
                {STATUS_LABEL[app.status]}
              </span>
            </h1>
            <p className="flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
              {app.plan} plan · Owner {app.owner?.name ?? 'not set'} ({app.department})
            </p>
          </div>
        </div>
        {app.renewsOn && days !== null && (
          <span
            className={cn(
              'rounded-full px-3 py-1.5 text-sm font-semibold',
              soon ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primary',
            )}
          >
            {days < 0
              ? `Renewed ${formatDate(app.renewsOn)}`
              : `Renews in ${days} ${days === 1 ? 'day' : 'days'} · ${formatDate(app.renewsOn)}`}
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        <Button variant="outline" onClick={jump('contract')}>
          <FileText aria-hidden="true" /> Read the contract
        </Button>
        <Button variant="outline" onClick={jump('suggestion')}>
          <Lightbulb aria-hidden="true" /> See savings ideas for this app
        </Button>
      </div>

      {canEdit && <DetailEdits app={app} options={options.data} all={canEditAll} />}
    </header>
  );
}
