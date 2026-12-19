import { Notification } from '../models';
import { categoryOf } from './notifyCategory';
import { currentTenant } from './tenant';

/** Notify users of the current company. Must be called inside a tenant request / withTenant(). */
export async function notify(userIds: string[], type: string, title: string, body: string, link?: string) {
  const ctx = currentTenant();
  if (!ctx) throw new Error('notify() called outside a tenant context');
  if (userIds.length === 0) return;
  await Notification.insertMany(
    [...new Set(userIds)].map((userId) => ({
      merchantId: ctx.merchantId,
      userId,
      type,
      category: categoryOf(type),
      title,
      body,
      link: link ?? null,
    })),
  );
}
