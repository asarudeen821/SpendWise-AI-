import type { AlertRule } from '@/api/reports';
import { EmptyState } from '@/components/common/EmptyState';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useToggleAlert } from '@/hooks/useReports';
import { cn } from '@/lib/utils';

export function AlertsSkeleton() {
  return (
    <Card className="grid gap-3 p-5">
      <Skeleton className="h-6 w-24" />
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-12" />
      ))}
    </Card>
  );
}

/** "Alerts": each one with an on/off switch and who gets told. */
export function AlertsCard({ items, canManage }: { items: AlertRule[]; canManage: boolean }) {
  const toggle = useToggleAlert();
  const on = items.filter((a) => a.enabled).length;

  return (
    <Card role="region" aria-labelledby="alerts-heading" className="p-5">
      <div className="flex items-end justify-between gap-2">
        <div>
          <h2 id="alerts-heading" className="font-heading text-lg font-semibold">
            Alerts
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {canManage
              ? 'Choose what SpendWise tells people about, and who hears it.'
              : 'What SpendWise tells people about. An owner or admin can change these.'}
          </p>
        </div>
        {items.length > 0 && (
          <p className="whitespace-nowrap text-sm font-medium text-muted-foreground">
            {on} of {items.length} on
          </p>
        )}
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="No alerts set up"
          body="Alerts appear here once your company's data is connected."
        />
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {items.map((a) => {
            const nameId = `alert-${a.key}`;
            return (
              <li key={a.key} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p id={nameId} className="font-medium text-foreground">
                    {a.name}
                  </p>
                  <p className="text-xs text-muted-foreground">{a.description}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Tells:{' '}
                    <span className="font-medium text-foreground">
                      {a.recipients.length > 0 ? a.recipients.join(', ') : 'Nobody yet'}
                    </span>
                  </p>
                </div>
                {canManage ? (
                  <Switch
                    checked={a.enabled}
                    onCheckedChange={(enabled) => toggle.mutate({ alert: a, enabled })}
                    aria-labelledby={nameId}
                  />
                ) : (
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-1 text-xs font-semibold',
                      a.enabled
                        ? 'bg-[#ecfdf5] text-success'
                        : 'bg-[#f4ecea] text-muted-foreground',
                    )}
                  >
                    {a.enabled ? 'On' : 'Off'}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
