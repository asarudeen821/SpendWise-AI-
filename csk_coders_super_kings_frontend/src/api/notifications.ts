import { api } from './api';
import type { AppNotification, NotificationCategory } from './dashboard';

export const NOTIFICATION_PAGE_SIZE = 20;

export type NotificationFilter = NotificationCategory | 'unread' | 'all';

export interface NotificationsPage {
  items: AppNotification[];
  /** Unread in the whole company inbox, whatever the filter. */
  unreadCount: number;
  nextCursor: string | null;
}

/** The real server sends readAt and link; the mock (and older servers) send read and page. */
interface RawNotification {
  id: string;
  title: string;
  body?: string | null;
  createdAt: string;
  category?: string | null;
  action?: string;
  readAt?: string | null;
  link?: string | null;
  read?: boolean;
  page?: string;
}
interface RawPage {
  items: RawNotification[];
  unreadCount: number;
  nextCursor?: string | null;
}

/** The server's SECURITY and EXECUTION (and anything unknown) read as System. */
export function toCategory(raw: string | null | undefined, page: string): NotificationCategory {
  const v = (raw ?? '').toLowerCase();
  if (v === 'approvals' || v === 'approval') return 'approvals';
  if (v === 'renewals' || v === 'renewal') return 'renewals';
  if (v === 'savings' || v === 'saving') return 'savings';
  if (v) return 'system';
  // An older server sends no category: read it off the page the row opens
  if (page.startsWith('renewals')) return 'renewals';
  if (page.startsWith('approvals')) return 'approvals';
  if (page.startsWith('savings-ideas') || page.startsWith('recommendations')) return 'savings';
  return 'system';
}

/** A stored link is "/m/acme/renewals?app=1" or "/renewals?app=1"; the app wants "renewals?app=1" (relative to the company). */
const pageOf = (link: string | null | undefined) =>
  link ? link.replace(/^\/m\/[^/]+\//, '').replace(/^\//, '') : 'notifications';

export function normalizeNotification(n: RawNotification): AppNotification {
  const page = n.page ?? pageOf(n.link);
  return {
    id: n.id,
    title: n.title,
    body: n.body ?? undefined,
    createdAt: n.createdAt,
    read: n.readAt !== undefined ? n.readAt !== null : (n.read ?? false),
    page,
    category: toCategory(n.category, page),
    action: n.action,
  };
}

/** Newest first. `cursor` is whatever the last page sent as nextCursor. */
export async function listNotifications(
  {
    filter = 'all',
    cursor,
    limit = NOTIFICATION_PAGE_SIZE,
  }: { filter?: NotificationFilter; cursor?: string; limit?: number },
  signal?: AbortSignal,
): Promise<NotificationsPage> {
  const q = new URLSearchParams({ limit: String(limit) });
  if (filter === 'unread') q.set('unread', 'true');
  else if (filter !== 'all') q.set('category', filter);
  if (cursor) q.set('cursor', cursor);
  const res = await api<RawPage>(`/notifications?${q.toString()}`, { signal });
  return {
    items: res.items.map(normalizeNotification),
    unreadCount: res.unreadCount,
    nextCursor: res.nextCursor ?? null,
  };
}

export const markNotificationRead = (id: string) =>
  api<void>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
