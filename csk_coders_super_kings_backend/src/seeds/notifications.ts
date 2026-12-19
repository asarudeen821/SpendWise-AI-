import 'dotenv/config';
import { categoryOf } from '../lib/notifyCategory';
import { withTenant, type TenantDb } from '../lib/tenant';
import { connectDb, disconnectDb, Merchant, Notification, User } from '../models';

const today = (minutesAgo: number, now: Date) => {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return new Date(Math.max(now.getTime() - minutesAgo * 60_000, start.getTime() + 1_000));
};
const dayAt = (daysBack: number, hour: number, minute: number, now: Date) => {
  const d = new Date(now);
  d.setDate(d.getDate() - daysBack);
  d.setHours(hour, minute, 0, 0);
  return d;
};

/** The Notifications board for one person: four unread today, then what was read yesterday and earlier this week. */
export async function seedNotifications(db: TenantDb, userId: string, now = new Date()) {
  const rows = [
    ['renewal.reminder', 'DocuSign notice date is tomorrow', 'Decide whether to renew DocuSign Business (₹2.7 L). 38 of 60 seats are unused.', '/renewals?vendor=docusign', today(30, now), false],
    ['approval.waiting', '3 savings need your approval', 'Zoom to Teams, leaver seats and Adobe plans, worth ₹15.2 L a year.', '/approvals', today(60, now), false],
    ['integration.needs_attention', 'Adobe connection needs attention', 'Sign-in expired, so Adobe usage data is 2 days old.', '/integrations', today(90, now), false],
    ['saving.new_ideas', '2 new savings ideas', '68 unassigned Zoom seats and a cheaper Slack plan, ₹2.0 L a year.', '/savings-ideas', today(120, now), false],
    ['approval.approved', 'Kavya L. approved: remove 120 leaver seats', 'Sent to procurement. Seats will be freed this week.', '/approvals', dayAt(1, 17, 12, now), true],
    ['application.unapproved', '8 apps found without approval', 'Notion, Canva, Grammarly and others, about ₹3.4 L a year.', '/applications', dayAt(1, 11, 20, now), true],
    ['invite.accepted', 'Kavya joined as Finance', 'She accepted your invitation.', '/people', dayAt(3, 10, 5, now), true],
    ['report.sent', 'Monthly spend summary sent', 'PDF emailed to Finance (3 people).', '/reports', dayAt(3, 9, 0, now), true],
  ] as const;
  await db.insertMany(
    Notification,
    rows.map(([type, title, body, link, createdAt, read]) => ({
      userId, type, category: categoryOf(type), title, body, link, createdAt, readAt: read ? createdAt : null,
    })),
  );
}

/** npm run db:seed:notifications: adds the board's notifications for the admin of Acme, only if they have none. Wipes nothing. */
async function main() {
  await connectDb();
  const acme = await Merchant.findOne({ slug: 'acme' });
  const dev = await User.findOne({ email: 'dev@consultant.app' });
  if (!acme || !dev) {
    console.log('No Acme company or dev@consultant.app: run npm run db:seed first.');
    return;
  }
  const added = await withTenant(acme.id, async (db) => {
    if ((await db.count(Notification, { userId: dev.id })) > 0) return 0;
    await seedNotifications(db, dev.id);
    return 8;
  });
  console.log(added ? 'Added 8 notifications for dev@consultant.app in Acme.' : 'dev@consultant.app already has notifications. Nothing to do.');
}

if (require.main === module) {
  main()
    .catch((e) => { console.error('Seeding notifications failed:', e.message ?? e); process.exitCode = 1; })
    .finally(() => disconnectDb());
}
