import { Bell } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { InlineError } from '@/components/common/InlineError';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { useNotifications } from '@/hooks/useDashboard';
import { useMarkAllRead, useMarkRead } from '@/hooks/useNotifications';
import { formatRelative } from '@/lib/formatRelative';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';

/** Bell with an unread count; opens the latest 5 notifications. */
export function NotificationsBell({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  const { data, isPending, isError, refetch } = useNotifications();
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();

  const unread = data?.unreadCount ?? 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative grid size-10 place-items-center rounded-control hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Bell className="size-5" aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold leading-4 text-white"
          >
            {unread}
          </span>
        )}
      </PopoverTrigger>

      <PopoverContent>
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="font-semibold">Notifications</h2>
          {unread > 0 && (
            <button
              type="button"
              onClick={() => markAll.mutate()}
              disabled={markAll.isPending}
              className="rounded-sm text-xs font-medium text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Mark all read
            </button>
          )}
        </div>

        {isPending ? (
          <div className="grid gap-3 p-4" aria-label="Loading notifications">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : isError ? (
          <div className="p-4">
            <InlineError
              message="We couldn't load your notifications."
              onRetry={() => void refetch()}
            />
          </div>
        ) : data.items.length === 0 ? (
          <p className="px-4 py-8 text-center text-muted-foreground">You're all caught up.</p>
        ) : (
          <ul>
            {data.items.map((n) => (
              <li key={n.id} className="border-b border-border last:border-b-0">
                <Link
                  to={paths.companyPage(slug, n.page)}
                  onClick={() => {
                    if (!n.read) markRead.mutate(n.id);
                    setOpen(false);
                  }}
                  className="flex gap-3 px-4 py-3 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {n.read ? (
                    <span aria-hidden="true" className="mt-1.5 size-2 shrink-0" />
                  ) : (
                    <span
                      role="img"
                      aria-label="Unread"
                      className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                    />
                  )}
                  <span className="min-w-0">
                    <span className={cn('block text-sm', !n.read && 'font-semibold')}>
                      {!n.read && <span className="sr-only">Unread: </span>}
                      {n.title}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {formatRelative(n.createdAt)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        <div className="border-t border-border px-4 py-3 text-center">
          <Link
            to={paths.companyPage(slug, 'notifications')}
            onClick={() => setOpen(false)}
            className="rounded-sm text-sm font-medium text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            See all
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
