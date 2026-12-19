import { useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import type { AppNotification } from '@/api/dashboard';
import type { NotificationFilter } from '@/api/notifications';
import { EmptyState } from '@/components/common/EmptyState';
import { InlineError } from '@/components/common/InlineError';
import { NotificationRow } from '@/components/notifications/NotificationRow';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useGeneralSettings } from '@/hooks/useCompanySettings';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useMarkAllRead, useMarkRead, useNotificationList } from '@/hooks/useNotifications';
import {
  DEFAULT_TIME_ZONE,
  FILTER_CHIPS,
  groupNotifications,
  isFilter,
} from '@/lib/notificationUi';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';

const EMPTY_TITLE: Record<NotificationFilter, string> = {
  all: "You're all caught up",
  unread: 'No unread notifications',
  approvals: 'No approval notifications yet',
  renewals: 'No renewal notifications yet',
  savings: 'No savings notifications yet',
  system: 'No system notifications yet',
};

/** /m/:merchantSlug/notifications */
export default function Notifications() {
  const company = useOutletContext<Membership>();
  useDocumentTitle(`Notifications · ${company.name}`);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const show = params.get('show');
  const filter: NotificationFilter = isFilter(show) ? show : 'all';

  const list = useNotificationList(filter);
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();

  const items = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data]);
  // Today and Yesterday are the company's days (GET /merchant timeZone), not the browser's
  const timeZone = useGeneralSettings(company.companyId).data?.timeZone ?? DEFAULT_TIME_ZONE;
  const groups = useMemo(() => groupNotifications(items, undefined, timeZone), [items, timeZone]);
  const unread = list.data?.pages[0]?.unreadCount ?? 0;

  // Infinite scroll: when the end of the list scrolls into view, load the next page
  const end = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  useEffect(() => {
    const node = end.current;
    if (!node || !hasNextPage || typeof IntersectionObserver === 'undefined') return;
    const watcher = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
    });
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, items.length]);

  const choose = (id: NotificationFilter) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (id === 'all') next.delete('show');
        else next.set('show', id);
        return next;
      },
      { replace: true },
    );

  // The row is a link, so it opens by itself; this only marks it read first
  const open = (n: AppNotification) => {
    if (!n.read) markRead.mutate(n.id);
  };

  return (
    <div className="grid gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold">Notifications</h1>
          <p className="text-muted-foreground">Everything SpendWise told you, in one place.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost">
            <Link to={`${paths.settings(company.slug)}?tab=notifications`}>
              Notification settings
            </Link>
          </Button>
          <Button
            variant="outline"
            onClick={() => markAll.mutate()}
            disabled={unread === 0 || markAll.isPending}
          >
            Mark all as read
          </Button>
        </div>
      </header>

      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {FILTER_CHIPS.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={filter === c.id}
            onClick={() => choose(c.id)}
            className={cn(
              'rounded-full border px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              filter === c.id
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card hover:bg-slate-50',
            )}
          >
            {c.id === 'unread' && unread > 0 ? `Unread · ${unread}` : c.label}
          </button>
        ))}
      </div>

      {list.isError && items.length === 0 ? (
        <InlineError
          message="We couldn't load your notifications."
          onRetry={() => void list.refetch()}
        />
      ) : list.isPending ? (
        <div className="grid gap-3" aria-label="Loading notifications">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-card border border-border bg-card">
          <EmptyState
            title={EMPTY_TITLE[filter]}
            body={
              filter === 'all'
                ? 'New approvals, renewals and savings will show up here.'
                : undefined
            }
            action={
              filter === 'all' ? (
                <Button
                  variant="outline"
                  onClick={() => navigate(paths.companyPage(company.slug, 'overview'))}
                >
                  Go to Overview
                </Button>
              ) : (
                <Button variant="outline" onClick={() => choose('all')}>
                  Show all
                </Button>
              )
            }
          />
        </div>
      ) : (
        <>
          {groups.map((g) => (
            <section key={g.title} aria-labelledby={`group-${g.title}`} className="grid gap-2">
              <h2 id={`group-${g.title}`} className="text-sm font-semibold text-foreground">
                {g.title}
              </h2>
              <ul className="overflow-hidden rounded-card border border-border bg-card">
                {g.items.map((n) => (
                  <NotificationRow
                    key={n.id}
                    n={n}
                    slug={company.slug}
                    onOpen={open}
                    timeZone={timeZone}
                  />
                ))}
              </ul>
            </section>
          ))}
          {list.isError ? (
            <InlineError message="We couldn't load more." onRetry={() => void fetchNextPage()} />
          ) : null}
          {hasNextPage ? (
            <div ref={end} className="flex justify-center py-2">
              {isFetchingNextPage ? (
                <Skeleton className="h-10 w-full" aria-label="Loading more" />
              ) : typeof IntersectionObserver === 'undefined' ? (
                <Button variant="outline" onClick={() => void fetchNextPage()}>
                  Show more
                </Button>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
