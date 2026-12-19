import { notFound, validation } from '../lib/errors';
import type { NotificationCategory } from '../lib/notifyCategory';
import type { TenantDb } from '../lib/tenant';
import { Notification } from '../models';

const serialize = (n: Notification) => ({
  id: n.id,
  category: n.category,
  type: n.type,
  title: n.title,
  body: n.body,
  link: n.link,
  readAt: n.readAt ? n.readAt.toISOString() : null,
  createdAt: n.createdAt.toISOString(),
});

const encode = (n: Notification) => Buffer.from(JSON.stringify([n.createdAt.toISOString(), n.id])).toString('base64url');

function decode(cursor: string): { createdAt: Date; id: string } {
  try {
    const [iso, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as [string, string];
    const createdAt = new Date(iso);
    if (Number.isNaN(createdAt.getTime()) || typeof id !== 'string') throw new Error();
    return { createdAt, id };
  } catch {
    throw validation({ cursor: 'Invalid cursor' });
  }
}

export const unreadCountOf = (db: TenantDb, userId: string) =>
  db.count(Notification, { userId, readAt: null });

export async function list(
  db: TenantDb,
  userId: string,
  q: { categories?: NotificationCategory[]; unread?: boolean; limit: number; cursor?: string },
) {
  const filter: Record<string, unknown> = { userId };
  if (q.categories?.length) filter.category = { $in: q.categories };
  if (q.unread) filter.readAt = null;
  if (q.cursor) {
    const c = decode(q.cursor);
    filter.$or = [{ createdAt: { $lt: c.createdAt } }, { createdAt: c.createdAt, _id: { $lt: c.id } }];
  }
  const [found, unreadCount] = await Promise.all([
    db.find(Notification, filter).sort({ createdAt: -1, _id: -1 }).limit(q.limit + 1),
    unreadCountOf(db, userId),
  ]);
  const rows = found.slice(0, q.limit);
  return {
    items: rows.map(serialize),
    nextCursor: found.length > q.limit ? encode(rows[rows.length - 1]) : null,
    unreadCount,
  };
}

export async function markRead(db: TenantDb, userId: string, id: string) {
  const n = await db.findOne(Notification, { _id: id, userId });
  if (!n) throw notFound('Notification not found');
  if (!n.readAt) await db.updateOne(Notification, { _id: id, userId }, { $set: { readAt: new Date() } });
  return { unreadCount: await unreadCountOf(db, userId) };
}

export async function markAllRead(db: TenantDb, userId: string) {
  const unread = await db.find(Notification, { userId, readAt: null }).select('_id');
  const ids = unread.map((n) => n.id);
  if (ids.length) {
    await db.updateMany(Notification, { _id: { $in: ids }, userId }, { $set: { readAt: new Date() } });
  }
  return { ids, unreadCount: 0 };
}

export async function markUnread(db: TenantDb, userId: string, ids: string[]) {
  if (ids.length) {
    await db.updateMany(Notification, { _id: { $in: ids }, userId }, { $set: { readAt: null } });
  }
}

export async function purgeOlderThan(db: TenantDb, days: number, now = new Date()) {
  const cutoff = new Date(now.getTime() - days * 86_400_000);
  const res = await db.deleteMany(Notification, { createdAt: { $lt: cutoff } });
  return res.deletedCount ?? 0;
}
