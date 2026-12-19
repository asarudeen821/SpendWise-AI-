import { toast } from 'sonner';
import type { NotificationMode } from '@/api/settings';
import { InlineError } from '@/components/common/InlineError';
import { ProfileSection as SettingsSection } from '@/components/profile/ProfileSection';
import { Skeleton } from '@/components/ui/skeleton';
import {
  settingsErrorText,
  useNotificationSettings,
  useSaveNotifications,
} from '@/hooks/useCompanySettings';
import { NOTIFICATION_OPTIONS, notificationLabel } from '@/lib/settings';
import { cn } from '@/lib/utils';

/** How the company is told about approvals, renewals and savings. Saved on every change. */
export function NotificationsTab({ companyId }: { companyId: string }) {
  const settings = useNotificationSettings(companyId);
  const save = useSaveNotifications(companyId);

  if (settings.isPending) return <NotificationsSkeleton />;
  if (!settings.data) {
    return (
      <InlineError
        message="We couldn't load the notification settings."
        onRetry={() => void settings.refetch()}
      />
    );
  }
  const current = settings.data.mode;

  const choose = (mode: NotificationMode) => {
    if (mode === current) return;
    const before = current;
    save.mutate(
      { mode },
      {
        onSuccess: () =>
          toast.success(`Notifications: ${notificationLabel(mode)}`, {
            action: {
              label: 'Undo',
              onClick: () =>
                save.mutate(
                  { mode: before },
                  {
                    onSuccess: () => toast.success(`Back to ${notificationLabel(before)}`),
                    onError: (error) =>
                      toast.error(settingsErrorText(error, "We couldn't undo that. Try again.")),
                  },
                ),
            },
          }),
        onError: (error) =>
          toast.error(settingsErrorText(error, "We couldn't save that. Try again.")),
      },
    );
  };

  return (
    <SettingsSection
      title="Notifications"
      description="How the company is told about approvals, renewals and new savings. People can still turn off emails for themselves."
    >
      <fieldset>
        <legend className="sr-only">How the company is told</legend>
        <div className="grid gap-3">
          {NOTIFICATION_OPTIONS.map((o) => {
            const id = `notify-${o.value}`;
            const selected = o.value === current;
            return (
              <label
                key={o.value}
                htmlFor={id}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-control border p-4 transition-colors',
                  'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2',
                  selected ? 'border-primary bg-primary/5' : 'border-border hover:bg-background',
                )}
              >
                <input
                  id={id}
                  type="radio"
                  name="notification-delivery"
                  value={o.value}
                  checked={selected}
                  onChange={() => choose(o.value)}
                  aria-describedby={`${id}-desc`}
                  className="mt-0.5 size-4 shrink-0 accent-primary focus-visible:outline-none"
                />
                <span className="min-w-0">
                  <span className="block font-semibold">{o.label}</span>
                  <span id={`${id}-desc`} className="mt-0.5 block text-sm text-muted-foreground">
                    {o.description}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
    </SettingsSection>
  );
}

function NotificationsSkeleton() {
  return (
    <div className="grid gap-3 rounded-card border border-border bg-card p-6">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-[72px] w-full" />
      ))}
      <span className="sr-only" role="status">
        Loading notification settings
      </span>
    </div>
  );
}
