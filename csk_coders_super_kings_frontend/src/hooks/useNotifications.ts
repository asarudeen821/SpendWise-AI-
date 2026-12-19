import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  markAllNotificationsRead,
  markNotificationsUnread,
  type NotificationsResponse,
} from '@/api/dashboard';
import {
  listNotifications,
  markNotificationRead,
  type NotificationFilter,
  type NotificationsPage,
} from '@/api/notifications';
import { dashboardKeys } from '@/hooks/useDashboard';
import { useSession } from '@/hooks/useSession';

type Cached = NotificationsResponse | InfiniteData<NotificationsPage> | undefined;

export const notificationListKey = (companyId: string | null, filter: NotificationFilter) =>
  ['notifications', companyId, 'list', filter] as const;

/** Pages of notifications for one chip; the page loads the next one when you scroll to the end. */
export function useNotificationList(filter: NotificationFilter) {
  const { companyId } = useSession();
  return useInfiniteQuery({
    queryKey: notificationListKey(companyId, filter),
    queryFn: ({ pageParam, signal }) => listNotifications({ filter, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: companyId !== null,
  });
}

/** Marks rows read or unread in the bell's cache and in every list cache, so every count agrees at once. */
function patchRead(
  client: QueryClient,
  companyId: string | null,
  isRead: (id: string, was: boolean) => boolean,
) {
  const flip = <T extends { id: string; read: boolean }>(items: T[]) =>
    items.map((n) => ({ ...n, read: isRead(n.id, n.read) }));
  client.setQueriesData<Cached>({ queryKey: dashboardKeys.notifications(companyId) }, (old) => {
    if (!old) return old;
    if ('pages' in old) {
      // Unread count is the whole inbox's, so work it out from the page that knows it best: the first
      const before = old.pages[0]?.items ?? [];
      const after = flip(before);
      const delta = after.filter((n) => !n.read).length - before.filter((n) => !n.read).length;
      return {
        ...old,
        pages: old.pages.map((p) => ({
          ...p,
          items: flip(p.items),
          unreadCount: Math.max(0, p.unreadCount + delta),
        })),
      };
    }
    const items = flip(old.items);
    return {
      ...old,
      items,
      unreadCount: Math.max(
        0,
        old.unreadCount +
          items.filter((n) => !n.read).length -
          old.items.filter((n) => !n.read).length,
      ),
    };
  });
}

/** Opening a row marks it read straight away; if the server says no, it goes back to unread. */
export function useMarkRead() {
  const { companyId } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: markNotificationRead,
    onMutate: (id: string) => patchRead(client, companyId, (x, was) => (x === id ? true : was)),
    onError: (_e, id) => {
      patchRead(client, companyId, (x, was) => (x === id ? false : was));
      toast.error("We couldn't mark that as read.");
    },
    onSettled: () =>
      void client.invalidateQueries({ queryKey: dashboardKeys.notifications(companyId) }),
  });
}

/** "Mark all as read", with an Undo that puts back exactly the ones that were unread. */
export function useMarkAllRead() {
  const { companyId } = useSession();
  const client = useQueryClient();
  const refresh = () =>
    void client.invalidateQueries({ queryKey: dashboardKeys.notifications(companyId) });
  const undo = useMutation({ mutationFn: markNotificationsUnread, onSettled: refresh });
  return useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: ({ ids }) => {
      patchRead(client, companyId, () => true);
      refresh();
      toast.success('All notifications marked as read', {
        action: {
          label: 'Undo',
          onClick: () => {
            const restored = new Set(ids);
            patchRead(client, companyId, (id, was) => (restored.has(id) ? false : was));
            undo.mutate(ids);
          },
        },
      });
    },
    onError: () => toast.error("We couldn't mark them as read. Try again."),
  });
}
