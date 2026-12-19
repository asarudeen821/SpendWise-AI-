import { z } from 'zod';
import { NOTIFICATION_CATEGORIES, type NotificationCategory } from '../lib/notifyCategory';

/** What a chip can ask for: the stored categories, or the screen's own words (System covers SYSTEM, EXECUTION and SECURITY). */
const ALIASES: Record<string, NotificationCategory[]> = {
  APPROVALS: ['APPROVAL'], RENEWALS: ['RENEWAL'], SAVINGS: ['SAVING'], SYSTEM: ['SYSTEM', 'EXECUTION', 'SECURITY'],
};

const categories = z
  .string()
  .max(100)
  .transform((s, ctx) => {
    const out = new Set<NotificationCategory>();
    for (const raw of s.split(',').map((x) => x.trim().toUpperCase()).filter(Boolean)) {
      const mapped = ALIASES[raw] ?? ((NOTIFICATION_CATEGORIES as readonly string[]).includes(raw) ? [raw as NotificationCategory] : null);
      if (!mapped) {
        ctx.addIssue({ code: 'custom', message: 'Choose approval, renewal, saving, system, execution or security' });
        return z.NEVER;
      }
      mapped.forEach((c) => out.add(c));
    }
    return [...out];
  });

export const listNotificationsQuery = z.strictObject({
  category: categories.optional(),
  unread: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  limit: z.coerce.number().int().min(1, 'Use 1 to 100').max(100, 'Use 1 to 100').default(25),
  cursor: z.string().max(300).optional(),
});

export const notificationIdParams = z.strictObject({ id: z.uuid('Invalid notification id') });
export const idsBody = z.strictObject({ ids: z.array(z.uuid()).max(200) });
