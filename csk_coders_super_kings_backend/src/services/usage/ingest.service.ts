import crypto from 'crypto';
import type { AnyBulkWriteOperation } from 'mongoose';
import type { TenantDb } from '../../lib/tenant';
import { App, AppSeat, UsageEvent } from '../../models';
import type { IUsageEvent, UsageSource } from '../../models/UsageEvent';
import { normaliseVendorName } from '../../models/Vendor';
import type { UsageEventInput } from '../../validators/usage';
import { accountKey, matchPeople } from '../people/identity';

export interface IngestResult {
  received: number;
  stored: number;
  /** Rows whose person or app isn't known to this company. */
  unmatched: number;
}

interface Key {
  appId: string;
  employeeId: string;
  day: string;
  actions: number;
}

/**
 * Store usage events for the request's company (from an import or a connector).
 * People are matched by email (any case) or an alias email, apps by name (exact, then ignoring case, punctuation and "Inc").
 * Sending the same rows again changes nothing; a seat's lastActiveAt moves forward to its latest day,
 * so the Licences screen agrees with Usage analytics.
 * The caller refreshes usage_daily afterwards (refreshUsageViews).
 */
export async function ingestUsage(db: TenantDb, rows: UsageEventInput[], source: UsageSource): Promise<IngestResult> {
  // Email, then alias; people we can't find are listed in the data checks (unmatched_accounts)
  const matched = await matchPeople(db, rows.map((r) => ({ email: r.email })), source === 'CONNECTOR' ? 'CONNECTOR' : 'USAGE_IMPORT');
  const personByEmail = new Map(rows.map((r) => [r.email.toLowerCase(), matched.get(accountKey({ email: r.email }))]));

  const apps = await App.find(db.scope({ status: { $ne: 'RETIRED' } }))
    .sort({ createdAt: 1 })
    .select('name');
  const appByName = new Map<string, string>();
  const appByNormalised = new Map<string, string>();
  for (const a of apps) {
    if (!appByName.has(a.name.toLowerCase())) appByName.set(a.name.toLowerCase(), a.id);
    const n = normaliseVendorName(a.name);
    if (!appByNormalised.has(n)) appByNormalised.set(n, a.id);
  }

  // One row per person, app and day; repeats in the same batch add their actions together
  const merged = new Map<string, Key>();
  let unmatched = 0;
  for (const r of rows) {
    const employeeId = personByEmail.get(r.email.toLowerCase());
    const appId = appByName.get(r.app.trim().toLowerCase()) ?? appByNormalised.get(normaliseVendorName(r.app));
    if (!employeeId || !appId) {
      unmatched += 1;
      continue;
    }
    const key = `${appId}|${employeeId}|${r.day}`;
    const prev = merged.get(key);
    if (prev) prev.actions += r.actions ?? 1;
    else merged.set(key, { appId, employeeId, day: r.day, actions: r.actions ?? 1 });
  }
  const keys = [...merged.values()];
  if (keys.length === 0) return { received: rows.length, stored: 0, unmatched };

  const existingEvents = await UsageEvent.find(
    db.scope({
      appId: { $in: [...new Set(keys.map((k) => k.appId))] },
      employeeId: { $in: [...new Set(keys.map((k) => k.employeeId))] },
      day: { $in: [...new Set(keys.map((k) => k.day))] },
    }),
  ).select('appId employeeId day actions');

  const existingMap = new Map(existingEvents.map((e) => [`${e.appId}|${e.employeeId}|${e.day}`, e]));
  const eventOps: AnyBulkWriteOperation<IUsageEvent>[] = [];
  for (const k of keys) {
    const hit = existingMap.get(`${k.appId}|${k.employeeId}|${k.day}`);
    if (!hit) {
      eventOps.push({
        insertOne: {
          document: {
            _id: crypto.randomUUID(),
            merchantId: db.merchantId,
            appId: k.appId,
            employeeId: k.employeeId,
            day: k.day,
            usedAt: new Date(`${k.day}T12:00:00Z`),
            actions: k.actions,
            source,
            createdBy: null,
          } as unknown as IUsageEvent,
        },
      });
    } else if (k.actions > hit.actions) {
      eventOps.push({
        updateOne: {
          filter: { _id: hit.id },
          update: { $set: { actions: k.actions } },
        },
      });
    }
  }
  if (eventOps.length) await UsageEvent.bulkWrite(eventOps, { ordered: false });

  // Advance lastActiveAt on matching seats
  const maxDayBySeat = new Map<string, string>();
  for (const k of keys) {
    const sk = `${k.appId}|${k.employeeId}`;
    const prev = maxDayBySeat.get(sk);
    if (!prev || k.day > prev) maxDayBySeat.set(sk, k.day);
  }
  const seats = await AppSeat.find(
    db.scope({
      appId: { $in: [...new Set(keys.map((k) => k.appId))] },
      employeeId: { $in: [...new Set(keys.map((k) => k.employeeId))] },
    }),
  ).select('appId employeeId lastActiveAt');

  const seatOps = [];
  for (const s of seats) {
    const maxDay = maxDayBySeat.get(`${s.appId}|${s.employeeId}`);
    if (!maxDay) continue;
    const target = new Date(`${maxDay}T00:00:00Z`);
    if (!s.lastActiveAt || s.lastActiveAt.getTime() < target.getTime()) {
      seatOps.push({
        updateOne: {
          filter: { _id: s.id },
          update: { $set: { lastActiveAt: target } },
        },
      });
    }
  }
  if (seatOps.length) await AppSeat.bulkWrite(seatOps, { ordered: false });

  return { received: rows.length, stored: keys.length, unmatched };
}
