import { primaryWebOrigin } from '../../config/env';
import { logger } from '../../lib/logger';
import { sendMail } from '../../lib/mailer';
import { renewalReminderMail } from '../../lib/mailTemplates';
import { notify } from '../../lib/notify';
import { withTenant, type TenantDb } from '../../lib/tenant';
import { Membership, Merchant, RenewalReminder, User } from '../../models';
import { dayMonth } from '../../services/people/people.service';
import { icsFileName, icsFor } from '../../services/renewals/ics';
import { loadRenewals, REMINDER_DAYS, type RenewalItem } from '../../services/renewals/renewals.service';

/** Only renewals still waiting for someone to decide get reminders. */
const UNDECIDED = new Set<RenewalItem['status']>(['NEEDS_DECISION', 'UPCOMING']);

const when = (days: number, date: string) => (days === 1 ? `tomorrow, ${dayMonth(date)}` : `in ${days} days, on ${dayMonth(date)}`);

/**
 * Logs the reminder; true only the first time (renewal_reminders is unique per renewal, renewal date and
 * days-before), so a second run on the same day, or a retry, never sends twice.
 */
async function claim(db: TenantDb, item: RenewalItem, daysBefore: number): Promise<boolean> {
  try {
    await db.create(RenewalReminder, {
      appId: item.kind === 'APP' ? item.id : null,
      contractId: item.kind === 'CONTRACT' ? item.id : null,
      renewalDate: item.renewalDate,
      daysBefore,
    });
    return true;
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000) return false;
    throw err;
  }
}

/** One company's reminders. */
export async function remindCompany(db: TenantDb, company: { name: string; slug: string }): Promise<number> {
  const due = (await loadRenewals(db)).filter(
    // Contracts with no app are reminded by the Contracts screen's own job (jobs/contractReminders.ts)
    (i) => i.kind === 'APP' && UNDECIDED.has(i.status) && (REMINDER_DAYS as readonly number[]).includes(i.daysToNotice),
  );
  if (due.length === 0) return 0;
  const procurement = (await Membership.find({ merchantId: db.merchantId, role: 'PROCUREMENT' }).select('userId')).map((m) => m.userId);

  let sent = 0;
  for (const item of due) {
    if (!(await claim(db, item, item.daysToNotice))) continue;
    const to = [...new Set([...procurement, item.owner?.id].filter((u): u is string => !!u))];
    const title = `Notice date for ${item.app} is ${when(item.daysToNotice, item.noticeDate)}`;
    const body = `Decide by then or it renews on its own on ${dayMonth(item.renewalDate)} (${item.yearlyCost.formatted} a year). Suggested: ${item.suggestion.label}.`;
    await notify(to, 'renewal.reminder', title, body, `/renewals?app=${item.id}`);

    if (to.length > 0) {
      const users = await User.find({ _id: { $in: to } }).select('email');
      const link = `${primaryWebOrigin()}/m/${company.slug}/renewals?app=${item.id}`;
      const ics = { filename: icsFileName(item.app), text: icsFor([item], company.slug) };
      for (const u of users) {
        await sendMail(renewalReminderMail(u.email, company.name, title, body, link, ics));
      }
    }
    sent += 1;
  }
  return sent;
}

/**
 * Daily at 08:00 IST: remind the app owner and procurement 60, 30, 7 and 1 days before each notice date
 * (in-app and by email with the .ics attached). Each company runs on its own, so one failure doesn't stop the rest.
 */
export async function renewalReminders() {
  const merchants = await Merchant.find({ paused: false }).select('name slug');
  let sent = 0;
  let failed = 0;
  for (const m of merchants) {
    try {
      sent += await withTenant(m.id, (db) => remindCompany(db, { name: m.name, slug: m.slug }));
    } catch (err) {
      failed += 1;
      logger.error({ merchantId: m.id, err: (err as Error).message }, 'renewal reminders failed');
    }
  }
  return { companies: merchants.length, sent, failed };
}
