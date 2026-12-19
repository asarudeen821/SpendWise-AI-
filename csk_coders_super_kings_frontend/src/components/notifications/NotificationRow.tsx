import { Link } from 'react-router-dom';
import type { AppNotification } from '@/api/dashboard';
import { Button } from '@/components/ui/button';
import { CATEGORY_DOT, CATEGORY_LABEL, defaultAction, formatWhen } from '@/lib/notificationUi';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';

/** One notification. The whole row opens it (and marks it read); the button on the right does the same. */
export function NotificationRow({
  n,
  slug,
  onOpen,
  timeZone,
}: {
  n: AppNotification;
  slug: string;
  onOpen: (n: AppNotification) => void;
  /** The company's time zone, for "2:40 pm" and "Mon". */
  timeZone: string;
}) {
  const category = n.category ?? 'system';
  const to = paths.companyPage(slug, n.page);
  const action = n.action ?? defaultAction(category);
  return (
    <li className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0">
      <span
        aria-hidden="true"
        className={cn(
          'size-2 shrink-0 rounded-full',
          CATEGORY_DOT[category],
          n.read && 'opacity-40',
        )}
      />
      <Link
        to={to}
        onClick={() => onOpen(n)}
        className="min-w-0 flex-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className={cn('block text-sm', n.read ? 'font-medium' : 'font-semibold')}>
          {!n.read && <span className="sr-only">Unread: </span>}
          {n.title}
        </span>
        {n.body ? <span className="block text-sm text-muted-foreground">{n.body}</span> : null}
        <span className="block text-xs text-muted-foreground">
          {formatWhen(n.createdAt, undefined, timeZone)} · {CATEGORY_LABEL[category]}
        </span>
      </Link>
      {/* Its own dot, apart from the category colour, so unread doesn't rest on bold text alone */}
      {!n.read ? (
        <span
          role="img"
          aria-label="Unread"
          className="size-2.5 shrink-0 rounded-full bg-primary"
        />
      ) : null}
      <Button asChild variant="outline" size="sm" className="shrink-0">
        <Link to={to} onClick={() => onOpen(n)} aria-label={`${action}: ${n.title}`}>
          {action}
        </Link>
      </Button>
    </li>
  );
}
