import 'dotenv/config';
import crypto from 'crypto';
import type { AnyBulkWriteOperation } from 'mongoose';
import { withTenant, type TenantDb } from '../lib/tenant';
import { AppSeat, connectDb, disconnectDb, Employee, Merchant, UsageEvent } from '../models';
import type { IUsageEvent } from '../models/UsageEvent';
import { refreshUsageViews } from '../services/usage/refresh.service';

const DAY_MS = 86_400_000;
const toDayIndex = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
const fromDayIndex = (idx: number) => new Date(idx * DAY_MS).toISOString().slice(0, 10);

/**
 * Usage history for every seat of the company in `db`, with no randomness.
 *
 * Every seat with a lastActiveAt gets an event on that day and then one a week going back to its start,
 * and never one after it. Safe to run again: a day that already has an event is skipped.
 *
 * Call refreshUsageViews() afterwards to rebuild usage_daily.
 */
export async function seedUsage(db: TenantDb): Promise<number> {
  const todayIso = new Date().toISOString().slice(0, 10);
  const todayIdx = toDayIndex(todayIso);

  const [seats, existing] = await Promise.all([
    AppSeat.find(db.scope({ lastActiveAt: { $ne: null } })).sort({ _id: 1 }).select('appId employeeId lastActiveAt'),
    UsageEvent.find(db.scope({})).select('appId employeeId day'),
  ]);

  const seen = new Set(existing.map((e) => `${e.appId}|${e.employeeId}|${e.day}`));
  const docs: AnyBulkWriteOperation<IUsageEvent>[] = [];
  let rowNum = 0;

  for (const s of seats) {
    if (!s.lastActiveAt) continue;
    const lastDayIso = s.lastActiveAt.toISOString().slice(0, 10);
    const lastIdx = toDayIndex(lastDayIso);
    if (lastIdx > todayIdx) continue;
    rowNum += 1;
    const firstIdx = Math.min(
      lastIdx,
      lastIdx >= todayIdx - 29 && rowNum % 10 >= 7
        ? todayIdx - ((rowNum * 37) % 180)
        : lastIdx - 420,
    );
    const steps = Math.floor((lastIdx - firstIdx) / 7);
    for (let k = 0; k <= steps; k += 1) {
      const dayIdx = lastIdx - 7 * k;
      const day = fromDayIndex(dayIdx);
      const key = `${s.appId}|${s.employeeId}|${day}`;
      if (seen.has(key)) continue;
      seen.add(key);
      docs.push({
        insertOne: {
          document: {
            _id: crypto.randomUUID(),
            merchantId: db.merchantId,
            appId: s.appId,
            employeeId: s.employeeId,
            day,
            usedAt: new Date(`${day}T12:00:00Z`),
            actions: 1 + ((rowNum + k) % 5),
            source: 'SEED',
            createdBy: null,
          } as unknown as IUsageEvent,
        },
      });
    }
  }

  for (let i = 0; i < docs.length; i += 5000) {
    await UsageEvent.bulkWrite(docs.slice(i, i + 5000), { ordered: false });
  }

  // Ensure inactive employees have both leftAt and leftOn populated
  const leavers = await Employee.find(
    db.scope({ status: 'INACTIVE', $or: [{ leftAt: null }, { leftOn: null }] }),
  ).select('leftAt leftOn');
  if (leavers.length) {
    const ops = leavers.map((e) => {
      let hash = 0;
      for (let i = 0; i < e.id.length; i += 1) hash = (hash * 31 + e.id.charCodeAt(i)) | 0;
      const fallback = fromDayIndex(todayIdx - (5 + (Math.abs(hash) % 60)));
      const day = e.leftAt ?? e.leftOn ?? fallback;
      return { updateOne: { filter: { _id: e.id }, update: { $set: { leftAt: e.leftAt ?? day, leftOn: e.leftOn ?? day } } } };
    });
    await Employee.bulkWrite(ops);
  }

  return docs.length;
}

/** `npm run db:seed:usage`: add usage to the demo companies that already exist, then rebuild the view. */
async function main() {
  await connectDb();
  for (const slug of ['acme', 'nova']) {
    const merchant = await Merchant.findOne({ slug });
    if (!merchant) {
      console.log(`No company "${slug}": run npm run db:seed first.`);
      continue;
    }
    console.log(`${merchant.name}: added ${await withTenant(merchant.id, (db) => seedUsage(db))} usage events`);
  }
  await refreshUsageViews();
}

if (require.main === module) {
  main()
    .catch((e: unknown) => {
      console.error('Seeding usage failed:', e instanceof Error ? e.message : e);
      process.exitCode = 1;
    })
    .finally(() => disconnectDb());
}
