import type { TenantDb } from '../lib/tenant';
import { App, Application, Employee } from '../models';
import { appKey, entryFor, matchApp } from '../services/applications/dictionary';
import { discover, ingest, type IngestEvent } from '../services/applications/discovery.service';

// The Applications screen: one app per subscription (found through procurement), plus apps found
// from sign-ins, company cards and expense claims (shadow IT). Runs after seedCompany.

const DAY = 24 * 3600 * 1000;

/** Subscription names that read better with the vendor in front, as on the design board. */
const DISPLAY_NAME: Record<string, string> = { 'Sales Cloud': 'Salesforce Sales Cloud' };

/** An app people use without approval, as it shows up in the raw data. */
export interface ShadowApp {
  /** How it appears on statements / sign-in logs (matched through the dictionary). */
  raw: string;
  /** People seen signing in with their work Google account. */
  sso?: number;
  /** Company card payments and what they add up to over the year (INR). */
  card?: { payments: number; total: number };
  /** People who claimed it on expenses, and the total (INR). */
  expense?: { people: number; total: number };
  /** First seen this month (counts in "found this month"); otherwise this many days ago. */
  isNew?: boolean;
  ageDays?: number;
  /** Someone asked for it to be approved this many days ago (status UNDER_REVIEW). */
  requestedDaysAgo?: number;
  requestedBy?: string;
}

/** Acme: 8 apps used without approval, ₹3.4 L a year in total; 3 found this month. */
export const ACME_SHADOW: ShadowApp[] = [
  { raw: 'NOTION LABS INC*8841 SAN FRANCISCO', sso: 37, card: { payments: 12, total: 110_000 }, ageDays: 140 },
  { raw: 'CANVA* 04012 SYDNEY', card: { payments: 14, total: 60_000 }, ageDays: 95 },
  { raw: 'Grammarly Premium', expense: { people: 9, total: 50_000 }, ageDays: 70 },
  { raw: 'loom.com', sso: 22, isNew: true },
  { raw: 'CALENDLY.COM', expense: { people: 6, total: 20_000 }, ageDays: 60, requestedDaysAgo: 6, requestedBy: 'Ravi Thomas' },
  { raw: 'OPENAI *CHATGPT SUBSCR', card: { payments: 11, total: 50_000 }, isNew: true },
  { raw: 'OTTER.AI', card: { payments: 5, total: 30_000 }, isNew: true },
  { raw: 'trello.com', sso: 18, card: { payments: 2, total: 20_000 }, ageDays: 210 },
];

export const NOVA_SHADOW: ShadowApp[] = [
  { raw: 'OPENAI *CHATGPT SUBSCR', card: { payments: 4, total: 24_000 }, ageDays: 30 },
  { raw: 'notion.so', sso: 6, ageDays: 45 },
];

/** Spread n dates evenly between from and to (ms). */
const spread = (n: number, from: number, to: number) =>
  Array.from({ length: n }, (_, i) => new Date(from + ((to - from) * (i + 1)) / (n + 1)));

/** Whole rupees that add up to total exactly. */
const parts = (total: number, n: number) =>
  Array.from({ length: n }, (_, i) => Math.floor(total / n) + (i < total % n ? 1 : 0));

/**
 * One APPROVED application per subscription, linked through apps.applicationId, then the shadow
 * apps through the real discovery code (ingest + discover).
 */
export async function seedApplications(
  db: TenantDb,
  opts: { slug: string; now?: number; shadow?: ShadowApp[]; extraEmails?: string[] },
) {
  const now = opts.now ?? Date.now();

  /* 1. Approved apps: one per subscription. */
  const subs = await App.find(db.scope({})).sort({ createdAt: 1, name: 1 });
  const approved = await db.insertMany(
    Application,
    subs.map((s, i) => {
      const name = DISPLAY_NAME[s.name] ?? s.name;
      return {
        name,
        normalisedName: appKey(name),
        category: s.category,
        foundBy: ['PROCUREMENT' as const],
        firstSeenAt: new Date(now - (400 + ((i * 37) % 900)) * DAY),
        users30d: s.seatsUsed,
        status: 'APPROVED' as const,
      };
    }),
  );
  if (subs.length) {
    await App.bulkWrite(
      subs.map((s, i) => ({ updateOne: { filter: { _id: s.id }, update: { $set: { applicationId: approved[i].id } } } })),
    );
  }

  // Approved apps that do the same job as another approved one (Monday.com and Asana, Box and Dropbox)
  const byKey = new Map(approved.map((a) => [a.normalisedName, a]));
  for (const app of approved) {
    const other = entryFor(app.name)?.overlapsWith;
    const target = other ? byKey.get(appKey(other)) : undefined;
    if (target && target.id !== app.id) {
      await db.updateOne(Application, { _id: app.id }, { $set: { overlapsApplicationId: target.id } });
    }
  }

  /* 2. Shadow IT, from raw sign-ins and card / expense lines. */
  const shadow = opts.shadow ?? [];
  if (shadow.length === 0) return { approved: approved.length, notApproved: 0 };

  const people = await Employee.find(db.scope({ status: 'ACTIVE' }))
    .select('email name')
    .sort({ email: 1 })
    .limit(400);
  const monthStart = (() => {
    const d = new Date(now);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - 5.5 * 3600 * 1000; // midnight in India
  })();
  const newFrom = Math.max(monthStart, now - 2 * DAY);

  const events: IngestEvent[] = [];
  const firstSeen = new Map<string, Date>();
  shadow.forEach((s, k) => {
    const emails = (n: number, offset: number) => {
      const list = [...(opts.extraEmails ?? []), ...people.map((p) => p.email)];
      return Array.from({ length: n }, (_, i) => list[(offset + i) % list.length]);
    };
    const start = s.isNew ? newFrom : now - 28 * DAY;
    const first = s.isNew ? new Date(newFrom) : new Date(now - (s.ageDays ?? 90) * DAY);
    firstSeen.set(s.raw, first);
    const ref = (kind: string, i: number) => `${opts.slug}-seed-${k}-${kind}-${i}`;

    const offset = k === 0 ? 0 : 40 + k * 53;
    const seen = emails(Math.max(s.sso ?? 0, s.card?.payments ?? 0, s.expense?.people ?? 0), offset);
    if (s.sso) {
      const who = seen;
      spread(s.sso, start, now - 3600 * 1000).forEach((at, i) =>
        events.push({ source: 'SSO', provider: 'google', name: s.raw, email: who[i], occurredAt: at, ref: ref('sso', i) }));
    }
    if (s.card) {
      const who = seen;
      const amounts = parts(s.card.total, s.card.payments);
      spread(s.card.payments, start, now - 3600 * 1000).forEach((at, i) =>
        events.push({ source: 'CARD', name: s.raw, email: who[i], amount: amounts[i], occurredAt: at, ref: ref('card', i) }));
    }
    if (s.expense) {
      const who = seen;
      const amounts = parts(s.expense.total, s.expense.people);
      spread(s.expense.people, start, now - 3600 * 1000).forEach((at, i) =>
        events.push({ source: 'EXPENSE', name: s.raw, email: who[i], amount: amounts[i], occurredAt: at, ref: ref('exp', i) }));
    }
  });

  await ingest(db, events);
  const found = await discover(db, new Date(now), { tellAdmins: false });

  // First-seen dates and review requests as the story needs them
  for (const s of shadow) {
    const app = await db.findOne(Application, { normalisedName: appKey(matchApp(s.raw)?.name ?? s.raw) });
    if (!app) continue;
    const patch: Record<string, unknown> = { firstSeenAt: firstSeen.get(s.raw)! };
    if (s.requestedDaysAgo !== undefined) {
      const requester = people[people.length - 1];
      if (s.requestedBy && requester) await db.updateOne(Employee, { _id: requester.id }, { $set: { name: s.requestedBy } });
      Object.assign(patch, {
        status: 'UNDER_REVIEW',
        requestedByEmployeeId: requester?.id ?? null,
        reviewRequestedAt: new Date(now - s.requestedDaysAgo * DAY),
      });
    }
    await db.updateOne(Application, { _id: app.id }, { $set: patch });
  }
  return { approved: approved.length, notApproved: found.newApps.length };
}
