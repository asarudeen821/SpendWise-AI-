import { sendMail } from '../../lib/mailer';
import { formatInr } from '../../lib/money';
import { notify } from '../../lib/notify';
import type { TenantDb } from '../../lib/tenant';
import {
  AlertDelivery,
  AlertDigestItem,
  AlertRule,
  Anomaly,
  App,
  AppSeat,
  Approval,
  Connector,
  Contract,
  Employee,
  Membership,
  Merchant,
  NotificationPreference,
  User,
  Vendor,
} from '../../models';
import type { Role } from '../../models/Membership';
import type { DeliveryMode } from '../../models/NotificationPreference';
import { istDate } from './snapshots';

/** Something an alert rule found. The fingerprint makes sure each one is sent (or held back) only once. */
export interface AlertEvent {
  fingerprint: string;
  title: string;
  body: string;
  link: string;
}

interface RuleDef {
  key: string;
  name: string;
  description: string;
  on: boolean;
  roles: Role[];
  /** One message for many events at once (so a first run with 100 leavers is one alert, not 100). */
  many: (n: number) => string;
  events: (db: TenantDb, now: Date, base: string) => Promise<AlertEvent[]>;
}

const ROLE_LABEL: Record<Role, string> = {
  OWNER: 'Owners', ADMIN: 'IT admins', APP_OWNER: 'App owners', FINANCE: 'Finance', PROCUREMENT: 'Procurement', VIEWER: 'Viewers',
};

const addDaysIso = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** An alert for every open finding of one anomaly type (the anomaly rules decide what counts). */
const fromAnomalies = (type: string) => async (db: TenantDb, _now: Date, base: string) =>
  (await Anomaly.find(db.scope({ type, status: 'OPEN', resolvedAt: null })).sort({ detectedAt: 1 }))
    .map((r) => ({
      fingerprint: `anomaly:${r.id}`,
      title: `${r.subject}: ${r.change}`,
      body: String(r.noticed),
      link: `${base}/reports`,
    }));

const isoWeek = (d: Date) => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const start = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t.getTime() - start.getTime()) / 86_400_000 + 1) / 7)).padStart(2, '0')}`;
};

/** The 9 alerts, as on the Reports & alerts screen. `on` and `roles` are each company's defaults. */
export const ALERT_RULES: RuleDef[] = [
  {
    key: 'renewal_notice', name: 'Renewal notice date is near', description: '30 days before the last day to cancel or change a contract.',
    on: true, roles: ['APP_OWNER', 'PROCUREMENT'], many: (n) => `${n} contracts reach their notice date within 30 days`,
    events: async (db, now, base) => {
      const today = istDate(now);
      const plus30 = addDaysIso(today, 30);
      const [contracts, apps, vendors] = await Promise.all([
        db.find(Contract, { inApproval: false }),
        App.find(db.scope({})).select('name'),
        Vendor.find(db.scope({})).select('name'),
      ]);
      const appNames = new Map(apps.map((a) => [a.id, a.name]));
      const vendorNames = new Map(vendors.map((v) => [v.id, v.name]));
      const out: AlertEvent[] = [];
      for (const c of contracts) {
        const renews = c.renewalDate ?? c.endDate;
        if (!renews) continue;
        const deadline = addDaysIso(renews, -(c.noticeDays ?? 0));
        if (deadline >= today && deadline <= plus30) {
          const subject = (c.appId ? appNames.get(c.appId) : undefined) ?? (c.vendorId ? vendorNames.get(c.vendorId) : undefined) ?? 'A contract';
          out.push({
            fingerprint: `contract:${c.id}:${deadline}`,
            title: `${subject}: notice date ${deadline}`,
            body: `Decide before ${deadline} whether to renew, change or cancel${c.reference ? ` (${c.reference})` : ''}.`,
            link: `${base}/contracts`,
          });
        }
      }
      return out;
    },
  },
  {
    key: 'price_increase', name: 'Price goes up at renewal', description: 'When a renewal quote or bill is higher than this year’s price.',
    on: true, roles: ['FINANCE', 'PROCUREMENT'], many: (n) => `${n} renewal quotes are above this year’s price`,
    events: fromAnomalies('PRICE_TREND'),
  },
  {
    key: 'spending_anomaly', name: 'Unusual spending', description: 'When a bill is 25% or more above the usual amount.',
    on: true, roles: ['FINANCE'], many: (n) => `${n} bills are well above their usual amount`,
    events: fromAnomalies('SPEND_ANOMALY'),
  },
  {
    key: 'bill_mismatch', name: 'Bill does not match contract', description: 'When seats or prices on a bill differ from the contract.',
    on: true, roles: ['FINANCE', 'PROCUREMENT'], many: (n) => `${n} bills do not match their contracts`,
    events: fromAnomalies('CONTRACT_MISMATCH'),
  },
  {
    key: 'shadow_it', name: 'New app paid on a card', description: 'When someone pays for an app that is not approved.',
    on: true, roles: ['ADMIN'], many: (n) => `${n} apps are paid on cards with no subscription`,
    events: fromAnomalies('SHADOW_SPEND'),
  },
  {
    key: 'unused_seats', name: 'Seats not used for 30 days', description: 'A weekly list of seats nobody has used for a month.',
    on: true, roles: ['APP_OWNER'], many: (n) => `${n} weekly seat reports`,
    events: async (db, now, base) => {
      const cutoff = now.getTime() - 30 * 86_400_000;
      const [seatDocs, appDocs, empDocs] = await Promise.all([
        db.find(AppSeat, {}),
        App.find(db.scope({ status: { $ne: 'RETIRED' } })).select('seatsPurchased annualCost'),
        Employee.find(db.scope({ status: 'ACTIVE' })).select('_id'),
      ]);
      const appById = new Map(appDocs.map((a) => [a.id, a]));
      const activeEmpIds = new Set(empDocs.map((e) => e.id));
      let seats = 0;
      const appSet = new Set<string>();
      let cost = 0;
      for (const s of seatDocs) {
        const app = appById.get(s.appId);
        if (!app || !activeEmpIds.has(s.employeeId)) continue;
        if (!s.lastActiveAt || s.lastActiveAt.getTime() < cutoff) {
          seats += 1;
          appSet.add(app.id);
          if (app.seatsPurchased > 0) cost += app.annualCost / app.seatsPurchased;
        }
      }
      if (!seats) return [];
      return [{
        fingerprint: `week:${isoWeek(now)}`,
        title: `${seats.toLocaleString('en-IN')} seats not used for 30 days`,
        body: `Across ${appSet.size} apps, costing ${formatInr(cost)} a year.`,
        link: `${base}/licences`,
      }];
    },
  },
  {
    key: 'leaver_seats', name: 'Someone left but still has seats', description: 'When a person leaves and their seats are not removed.',
    on: true, roles: ['ADMIN', 'APP_OWNER'], many: (n) => `${n} people who left still have seats`,
    events: async (db, _now, base) => {
      const [leavers, seats, apps] = await Promise.all([
        Employee.find(db.scope({ status: 'INACTIVE' })).sort({ name: 1 }).select('name'),
        db.find(AppSeat, {}),
        App.find(db.scope({ status: { $ne: 'RETIRED' } })).select('_id'),
      ]);
      const liveApps = new Set(apps.map((a) => a.id));
      const countsByEmp = new Map<string, number>();
      for (const s of seats) {
        if (!liveApps.has(s.appId)) continue;
        countsByEmp.set(s.employeeId, (countsByEmp.get(s.employeeId) ?? 0) + 1);
      }
      return leavers
        .filter((e) => (countsByEmp.get(e.id) ?? 0) > 0)
        .map((e) => {
          const n = countsByEmp.get(e.id)!;
          return {
            fingerprint: `employee:${e.id}`,
            title: `${e.name} left but still has ${n} ${n === 1 ? 'seat' : 'seats'}`,
            body: 'Remove the seats or give them to someone who needs one.',
            link: `${base}/licences`,
          };
        });
    },
  },
  {
    key: 'approval_waiting', name: 'Approval waiting more than 3 days', description: 'A reminder to the next person in the approval chain.',
    on: false, roles: ['OWNER', 'ADMIN'], many: (n) => `${n} approvals have waited more than 3 days`,
    events: async (db, now, base) =>
      (await db.find(Approval, {
        status: { $in: ['IN_APPROVAL', 'CHANGES_REQUESTED'] },
        createdAt: { $lt: new Date(now.getTime() - 3 * 86_400_000) },
      })).map((r) => ({
        fingerprint: `approval:${r.id}`,
        title: `Waiting more than 3 days: ${r.title}`,
        body: 'This approval has not moved for more than 3 days.',
        link: `${base}/approvals`,
      })),
  },
  {
    key: 'sync_failed', name: 'Data sync failed', description: 'When a connected system stops sending data.',
    on: true, roles: ['ADMIN'], many: (n) => `${n} connections stopped sending data`,
    events: async (db, _now, base) =>
      (await db.find(Connector, { status: 'ERROR' })).map((r) => {
        const last = r.lastSyncAt ? r.lastSyncAt.toISOString().slice(0, 16) : 'never';
        return {
          fingerprint: `connector:${r.id}:${last}`,
          title: `${r.provider} stopped syncing`,
          body: `The last good sync was ${last === 'never' ? 'never' : last.replace('T', ' ')}. Reconnect it in Integrations.`,
          link: `${base}/integrations`,
        };
      }),
  },
];

export const ALERT_KEYS = ALERT_RULES.map((r) => r.key) as [string, ...string[]];
const DEF = new Map(ALERT_RULES.map((r) => [r.key, r]));

/** Each company gets the 9 rules (with their defaults) the first time they are needed. */
export async function ensureRules(db: TenantDb) {
  const existing = await db.find(AlertRule, {});
  const have = new Set(existing.map((r) => r.key));
  const missing = ALERT_RULES.filter((r) => !have.has(r.key));
  if (missing.length) {
    try {
      await db.insertMany(
        AlertRule,
        missing.map((r) => ({ key: r.key, enabled: r.on, recipientsRoles: r.roles })),
        false,
      );
    } catch (err: unknown) {
      const e = err as { code?: number; writeErrors?: Array<{ code?: number }> };
      if (e?.code !== 11000 && !e?.writeErrors?.every((w) => w.code === 11000)) throw err;
    }
  }
  const found = await db.find(AlertRule, {});
  const byKey = new Map(found.map((r) => [r.key, r]));
  return ALERT_RULES.map((d) => byKey.get(d.key)!).filter(Boolean);
}

export function toRuleDto(r: AlertRule) {
  const d = DEF.get(r.key)!;
  const roles = (r.recipientsRoles ?? []) as Role[];
  return {
    key: r.key,
    name: d.name,
    description: d.description,
    on: r.enabled,
    enabled: r.enabled, // the web app's name for it
    recipientsRoles: roles,
    recipients: roles.map((x) => ROLE_LABEL[x] ?? x),
  };
}

export async function listAlerts(db: TenantDb, userId: string) {
  const rules = await ensureRules(db);
  return { items: rules.map(toRuleDto), preference: await preferenceOf(db, userId) };
}

export async function updateAlert(db: TenantDb, key: string, patch: { on?: boolean; recipientsRoles?: Role[] }) {
  const rules = await ensureRules(db);
  const rule = rules.find((r) => r.key === key)!;
  const before = toRuleDto(rule);
  const next: Partial<{ enabled: boolean; recipientsRoles: Role[] }> = {};
  if (patch.on !== undefined) {
    next.enabled = patch.on;
    rule.enabled = patch.on;
  }
  if (patch.recipientsRoles) {
    const unique = [...new Set(patch.recipientsRoles)];
    next.recipientsRoles = unique;
    rule.recipientsRoles = unique;
  }
  if (Object.keys(next).length) {
    await db.updateOne(AlertRule, { _id: rule.id }, { $set: next });
  }
  return { before, rule: toRuleDto(rule) };
}

/* ---------- Instant or daily digest, per person ---------- */

/** The company's setting decides for people who have not chosen: "every morning at 9" means the digest. */
async function companyDefault(db: TenantDb): Promise<{ delivery: DeliveryMode; email: boolean }> {
  const m = await Merchant.findById(db.merchantId).select('notificationMode');
  const mode = String(m?.notificationMode ?? 'INSTANT');
  return { delivery: mode === 'DAILY_9AM' ? 'DAILY_DIGEST' : 'INSTANT', email: mode !== 'IN_APP' };
}

export async function preferenceOf(db: TenantDb, userId: string) {
  const own = await db.findOne(NotificationPreference, { userId });
  if (own) return { delivery: own.delivery, source: 'YOU' as const };
  return { delivery: (await companyDefault(db)).delivery, source: 'COMPANY' as const };
}

export async function setPreference(db: TenantDb, userId: string, delivery: DeliveryMode) {
  const before = await preferenceOf(db, userId);
  await db.findOneAndUpdate(NotificationPreference, { userId }, { $set: { delivery } }, { upsert: true, returnDocument: 'after' });
  return { before, preference: { delivery, source: 'YOU' as const } };
}

interface Recipient {
  id: string;
  email: string;
  delivery: DeliveryMode;
}

async function recipientsFor(db: TenantDb, roles: Role[], fallback: DeliveryMode): Promise<Recipient[]> {
  if (roles.length === 0) return [];
  const memberships = await Membership.find({ merchantId: db.merchantId, role: { $in: roles } }).select('userId');
  const userIds = [...new Set(memberships.map((m) => m.userId))];
  if (userIds.length === 0) return [];
  const [users, prefs] = await Promise.all([
    User.find({ _id: { $in: userIds }, isActive: true }).select('email'),
    db.find(NotificationPreference, { userId: { $in: userIds } }),
  ]);
  const prefByUser = new Map(prefs.map((p) => [p.userId, p.delivery]));
  return users.map((u) => ({ id: u.id, email: u.email, delivery: prefByUser.get(u.id) ?? fallback }));
}

/**
 * Runs every alert rule for one company and tells people about what is new:
 * - a rule that is off records what came up as held back, so turning it on later does not replay old alerts;
 * - people who want alerts instantly get a notification (and an email unless the company keeps them in the app);
 * - people who want a daily digest get it in the 9 am digest instead.
 */
export async function runAlerts(db: TenantDb, now = new Date(), only?: string[]) {
  const rules = await ensureRules(db);
  const merchant = await Merchant.findById(db.merchantId).select('slug name');
  const base = `/m/${merchant?.slug ?? ''}`;
  const company = await companyDefault(db);
  const stats = { sent: 0, heldBack: 0, digest: 0, notified: 0 };

  for (const rule of rules) {
    if (only && !only.includes(rule.key)) continue;
    const def = DEF.get(rule.key)!;
    const events = await def.events(db, now, base);
    if (events.length === 0) continue;
    const seen = new Set(
      (await AlertDelivery.find(db.scope({ ruleKey: rule.key, fingerprint: { $in: events.map((e) => e.fingerprint) } })).select('fingerprint')).map(
        (d) => d.fingerprint,
      ),
    );
    const fresh = events.filter((e) => !seen.has(e.fingerprint));
    if (fresh.length === 0) continue;

    const people = rule.enabled ? await recipientsFor(db, rule.recipientsRoles as Role[], company.delivery) : [];
    try {
      await db.insertMany(
        AlertDelivery,
        fresh.map((e) => ({ ruleKey: rule.key, fingerprint: e.fingerprint, delivered: rule.enabled, recipients: people.length })),
        false,
      );
    } catch (err: unknown) {
      const e = err as { code?: number; writeErrors?: Array<{ code?: number }> };
      if (e?.code !== 11000 && !e?.writeErrors?.every((w) => w.code === 11000)) throw err;
    }
    if (!rule.enabled) {
      stats.heldBack += fresh.length;
      continue;
    }
    stats.sent += fresh.length;
    // Several at once become one message
    const message: AlertEvent =
      fresh.length > 3
        ? { fingerprint: '', title: def.many(fresh.length), body: fresh.slice(0, 5).map((e) => `• ${e.title}`).join('\n') + (fresh.length > 5 ? `\n… and ${fresh.length - 5} more` : ''), link: fresh[0].link }
        : fresh.length === 1
          ? fresh[0]
          : { fingerprint: '', title: def.many(fresh.length), body: fresh.map((e) => `• ${e.title}`).join('\n'), link: fresh[0].link };

    const instant = people.filter((p) => p.delivery === 'INSTANT');
    const digest = people.filter((p) => p.delivery === 'DAILY_DIGEST');
    if (instant.length) {
      await notify(instant.map((p) => p.id), `alert.${rule.key}`, message.title, message.body, message.link);
      stats.notified += instant.length;
      if (company.email) {
        for (const p of instant) {
          await sendMail({ to: p.email, subject: `SpendWise alert: ${message.title}`, text: `${message.body}\n\nOpen SpendWise: ${message.link}` });
        }
      }
    }
    if (digest.length) {
      await db.insertMany(
        AlertDigestItem,
        digest.map((p) => ({ userId: p.id, ruleKey: rule.key, title: message.title, body: message.body, link: message.link })),
      );
      stats.digest += digest.length;
    }
  }
  return stats;
}

/** The 9 am digest: everything waiting for each person, as one notification (and one email). */
export async function sendDigests(db: TenantDb, now = new Date()) {
  const items = await AlertDigestItem.find(db.scope({ sentAt: null })).sort({ createdAt: 1 });
  if (items.length === 0) return { people: 0, items: 0 };
  const company = await companyDefault(db);
  const byUser = new Map<string, AlertDigestItem[]>();
  for (const i of items) byUser.set(i.userId, [...(byUser.get(i.userId) ?? []), i]);
  const users = await User.find({ _id: { $in: [...byUser.keys()] } }).select('email');
  const emails = new Map(users.map((u) => [u.id, u.email]));
  for (const [userId, list] of byUser) {
    const title = `${list.length} ${list.length === 1 ? 'alert' : 'alerts'} from SpendWise`;
    const body = list.map((i) => `• ${i.title}`).join('\n');
    await notify([userId], 'alert.digest', title, body, list[0].link ?? undefined);
    const to = emails.get(userId);
    if (to && company.email) {
      await sendMail({ to, subject: `Your SpendWise digest: ${title}`, text: list.map((i) => `${i.title}\n${i.body}`).join('\n\n') });
    }
  }
  await db.updateMany(AlertDigestItem, { _id: { $in: items.map((i) => i.id) } }, { $set: { sentAt: now } });
  return { people: byUser.size, items: items.length };
}
