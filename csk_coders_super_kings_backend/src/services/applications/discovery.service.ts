import { writeAudit } from '../../lib/audit';
import { notify } from '../../lib/notify';
import type { TenantDb } from '../../lib/tenant';
import { Application, DiscoveryEvent, Membership } from '../../models';
import type { FoundBy } from '../../models/Application';
import type { DiscoverySource } from '../../models/DiscoveryEvent';
import { appKey, entryFor, matchApp } from './dictionary';
import { matchPeople } from '../people/identity';

export interface IngestEvent {
  source: DiscoverySource;
  provider?: string | null;
  name: string;
  email?: string | null;
  amount?: number | null;
  occurredAt: Date;
  ref: string;
}

const FOUND_BY_SOURCE: Record<DiscoverySource, FoundBy> = { SSO: 'SSO', CARD: 'CARD', EXPENSE: 'CARD', BROWSER: 'BROWSER' };
const DAY = 24 * 3600 * 1000;

export async function ingest(db: TenantDb, events: IngestEvent[]) {
  if (events.length === 0) return 0;
  const signIns = events.filter((e) => e.source === 'SSO' && e.email).map((e) => ({ email: e.email }));
  if (signIns.length) await matchPeople(db, signIns, 'SIGN_IN');

  const before = await db.count(DiscoveryEvent);
  const docs = events.map((e) => ({
    merchantId: db.merchantId,
    source: e.source,
    provider: e.provider ?? null,
    rawName: e.name.slice(0, 200),
    employeeEmail: e.email ? e.email.trim().toLowerCase() : null,
    amount: e.amount ?? null,
    occurredAt: e.occurredAt,
    externalRef: e.ref,
  }));
  try {
    await DiscoveryEvent.insertMany(docs, { ordered: false });
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    const name = (err as { name?: string })?.name;
    if (code !== 11000 && name !== 'MongoBulkWriteError') throw err;
  }
  return (await db.count(DiscoveryEvent)) - before;
}

async function refreshTotals(db: TenantDb, ids: string[], now: Date) {
  if (ids.length === 0) return;
  const since30 = new Date(now.getTime() - 30 * DAY);
  const since365 = new Date(now.getTime() - 365 * DAY);

  const events = await db
    .find(DiscoveryEvent, {
      applicationId: { $in: ids },
      occurredAt: { $gte: since365 },
    })
    .select('applicationId source employeeEmail amount occurredAt')
    .lean();

  const usersByApp = new Map<string, Set<string>>();
  const spendByApp = new Map<string, number>();
  for (const ev of events) {
    if (!ev.applicationId) continue;
    if (new Date(ev.occurredAt) >= since30 && ev.employeeEmail) {
      if (!usersByApp.has(ev.applicationId)) usersByApp.set(ev.applicationId, new Set());
      usersByApp.get(ev.applicationId)!.add(ev.employeeEmail);
    }
    if ((ev.source === 'CARD' || ev.source === 'EXPENSE') && ev.amount != null) {
      spendByApp.set(ev.applicationId, (spendByApp.get(ev.applicationId) ?? 0) + Number(ev.amount));
    }
  }

  await Promise.all(
    ids.map((id) =>
      db.updateOne(
        Application,
        { _id: id },
        {
          $set: {
            users30d: usersByApp.get(id)?.size ?? 0,
            outsideSpend: Math.round((spendByApp.get(id) ?? 0) * 100) / 100,
          },
        },
      ),
    ),
  );
}

export async function discover(db: TenantDb, now = new Date(), opts: { tellAdmins?: boolean } = {}) {
  const pending = await db.find(DiscoveryEvent, { matchedAt: null }).sort({ occurredAt: 1 });
  if (pending.length === 0) return { received: 0, matched: 0, newApps: [] as { id: string; name: string }[] };

  const apps = await db.find(Application);
  const byKey = new Map(apps.map((a) => [a.normalisedName, a]));
  const created: Application[] = [];
  const touched = new Set<Application>();
  const eventsFor = new Map<string, string[]>();
  const unmatched: string[] = [];

  for (const ev of pending) {
    const entry = matchApp(ev.rawName);
    if (!entry) {
      unmatched.push(ev.id);
      continue;
    }
    const key = appKey(entry.name);
    let app = byKey.get(key);
    if (!app) {
      app = await db.create(Application, {
        name: entry.name,
        normalisedName: key,
        category: entry.category,
        foundBy: [FOUND_BY_SOURCE[ev.source]],
        firstSeenAt: ev.occurredAt,
        status: 'NOT_APPROVED',
      });
      byKey.set(key, app);
      created.push(app);
    } else {
      const source = FOUND_BY_SOURCE[ev.source];
      if (!app.foundBy.includes(source)) app.foundBy = [...app.foundBy, source];
      if (ev.occurredAt < app.firstSeenAt) app.firstSeenAt = ev.occurredAt;
    }
    touched.add(app);
    eventsFor.set(app.id, [...(eventsFor.get(app.id) ?? []), ev.id]);
  }

  for (const app of touched) {
    const overlap = entryFor(app.name)?.overlapsWith;
    if (overlap && !app.overlapsApplicationId) {
      const other = byKey.get(appKey(overlap));
      if (other && other.id !== app.id && other.status === 'APPROVED') app.overlapsApplicationId = other.id;
    }
    if (app.isModified()) await app.save();
  }

  for (const [applicationId, ids] of eventsFor) {
    await db.updateMany(DiscoveryEvent, { _id: { $in: ids } }, { $set: { applicationId, matchedAt: now } });
  }
  if (unmatched.length) {
    await db.updateMany(DiscoveryEvent, { _id: { $in: unmatched } }, { $set: { matchedAt: now } });
  }
  await refreshTotals(db, [...touched].map((a) => a.id), now);

  const newApps = created.map((a) => ({ id: a.id, name: a.name }));
  if (newApps.length) {
    await writeAudit(
      { merchantId: db.merchantId, actorId: null, requestId: null },
      'application.discover',
      'Application',
      null,
      `Found ${newApps.length} new ${newApps.length === 1 ? 'app' : 'apps'} used without approval`,
      { apps: newApps.map((a) => a.name) },
    );
    if (opts.tellAdmins !== false) {
      const admins = await Membership.find({ merchantId: db.merchantId, role: { $in: ['OWNER', 'ADMIN'] } });
      await notify(
        admins.map((m) => m.userId),
        'application.found',
        newApps.length === 1 ? `New app found without approval: ${newApps[0].name}` : `${newApps.length} new apps found without approval`,
        newApps.map((a) => a.name).join(', '),
        '/applications?status=NOT_APPROVED',
      );
    }
  }
  return { received: pending.length, matched: pending.length - unmatched.length, newApps };
}

export async function refreshAll(db: TenantDb, now = new Date()) {
  const apps = await db.find(Application).select('_id').lean();
  await refreshTotals(db, apps.map((a) => a._id), now);
}
