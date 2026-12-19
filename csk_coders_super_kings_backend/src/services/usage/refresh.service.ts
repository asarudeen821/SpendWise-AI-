import crypto from 'crypto';
import { AppSeat, Employee, UsageDaily, UsageEvent, UsageViewState } from '../../models';

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 30;
const LOOKBACK_DAYS = 370;

const toDayIndex = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
const fromDayIndex = (idx: number) => new Date(idx * DAY_MS).toISOString().slice(0, 10);

/**
 * Rebuilds usage_daily (all companies) and records the day it was built for.
 * Calls are queued, so two refreshes never overlap.
 */
let queue: Promise<unknown> = Promise.resolve();
let generation = 0;

/** Bumped after every refresh, so cached answers computed from the old view are not reused. */
export const usageGeneration = () => generation;

export function refreshUsageViews(onlyMerchantId?: string): Promise<{ asOf: string; ms: number }> {
  const run = queue.then(async () => {
    const started = Date.now();
    const asOf = new Date().toISOString().slice(0, 10);
    const asOfIdx = toDayIndex(asOf);
    const startIdx = asOfIdx - LOOKBACK_DAYS;
    const minEventDay = fromDayIndex(startIdx - WINDOW_DAYS);
    const mFilter = onlyMerchantId ? { merchantId: onlyMerchantId } : {};

    const [seats, employees, events] = await Promise.all([
      AppSeat.find(mFilter).select('merchantId appId employeeId').lean(),
      Employee.find(mFilter).select('_id departmentId').lean(),
      UsageEvent.find({ ...mFilter, day: { $gte: minEventDay, $lte: asOf } })
        .select('merchantId appId employeeId day')
        .lean(),
    ]);

    const empDept = new Map(employees.map((e) => [e._id, e.departmentId ?? null]));
    const seatKeySet = new Set(seats.map((s) => `${s.merchantId}|${s.appId}|${s.employeeId}`));

    // Group active event days per held seat
    const seatEvents = new Map<string, number[]>();
    for (const ev of events) {
      const sk = `${ev.merchantId}|${ev.appId}|${ev.employeeId}`;
      if (!seatKeySet.has(sk)) continue;
      const idx = toDayIndex(ev.day);
      const list = seatEvents.get(sk);
      if (list) list.push(idx);
      else seatEvents.set(sk, [idx]);
    }

    const totalDays = asOfIdx - startIdx + 1;
    const diffByBucket = new Map<string, Int32Array>();

    for (const [sk, eventIndices] of seatEvents) {
      const [merchantId, appId, employeeId] = sk.split('|');
      const deptId = empDept.get(employeeId) ?? '';
      const bucketKey = `${merchantId}|${appId}|${deptId}`;
      let diff = diffByBucket.get(bucketKey);
      if (!diff) {
        diff = new Int32Array(totalDays + 1);
        diffByBucket.set(bucketKey, diff);
      }

      eventIndices.sort((a, b) => a - b);
      // Merge overlapping [evDay, evDay + 29] windows into disjoint intervals within [startIdx, asOfIdx]
      let curL = -1;
      let curR = -1;
      for (const d of eventIndices) {
        const l = Math.max(startIdx, d);
        const r = Math.min(asOfIdx, d + WINDOW_DAYS - 1);
        if (l > r) continue;
        if (curL === -1) {
          curL = l;
          curR = r;
        } else if (l <= curR + 1) {
          if (r > curR) curR = r;
        } else {
          diff[curL - startIdx] += 1;
          diff[curR - startIdx + 1] -= 1;
          curL = l;
          curR = r;
        }
      }
      if (curL !== -1) {
        diff[curL - startIdx] += 1;
        diff[curR - startIdx + 1] -= 1;
      }
    }

    const dayStrings = Array.from({ length: totalDays }, (_, i) => fromDayIndex(startIdx + i));
    const docs: { _id: string; merchantId: string; day: string; appId: string; departmentId: string | null; activeSeats: number }[] = [];

    for (const [bucketKey, diff] of diffByBucket) {
      const [merchantId, appId, deptId] = bucketKey.split('|');
      const departmentId = deptId || null;
      let running = 0;
      for (let i = 0; i < totalDays; i += 1) {
        running += diff[i]!;
        if (running > 0) {
          docs.push({
            _id: crypto.randomUUID(),
            merchantId,
            day: dayStrings[i]!,
            appId,
            departmentId,
            activeSeats: running,
          });
        }
      }
    }

    if (onlyMerchantId) {
      const existing = await UsageDaily.find({ merchantId: onlyMerchantId })
        .select('_id day appId departmentId activeSeats')
        .lean();
      if (existing.length > 0) {
        const keyOf = (day: string, appId: string, departmentId: string | null) =>
          `${day}|${appId}|${departmentId ?? ''}`;
        const existingMap = new Map(existing.map((e) => [keyOf(e.day, e.appId, e.departmentId), e]));
        const desiredKeys = new Set<string>();
        const ops: Record<string, unknown>[] = [];
        for (const d of docs) {
          const k = keyOf(d.day, d.appId, d.departmentId);
          desiredKeys.add(k);
          const cur = existingMap.get(k);
          if (!cur) {
            ops.push({ insertOne: { document: d } });
          } else if (cur.activeSeats !== d.activeSeats) {
            ops.push({ updateOne: { filter: { _id: cur._id }, update: { $set: { activeSeats: d.activeSeats } } } });
          }
        }
        const staleIds = existing
          .filter((e) => !desiredKeys.has(keyOf(e.day, e.appId, e.departmentId)))
          .map((e) => e._id);
        if (staleIds.length) {
          ops.push({ deleteMany: { filter: { _id: { $in: staleIds } } } });
        }
        for (let i = 0; i < ops.length; i += 10000) {
          await UsageDaily.collection.bulkWrite(
            ops.slice(i, i + 10000) as unknown as Parameters<typeof UsageDaily.collection.bulkWrite>[0],
            { ordered: false },
          );
        }
      } else {
        for (let i = 0; i < docs.length; i += 10000) {
          await UsageDaily.collection.insertMany(
            docs.slice(i, i + 10000) as unknown as Parameters<typeof UsageDaily.collection.insertMany>[0],
            { ordered: false },
          );
        }
      }
    } else {
      await UsageDaily.deleteMany({});
      for (let i = 0; i < docs.length; i += 10000) {
        await UsageDaily.collection.insertMany(
          docs.slice(i, i + 10000) as unknown as Parameters<typeof UsageDaily.collection.insertMany>[0],
          { ordered: false },
        );
      }
    }
    await UsageViewState.findOneAndUpdate(
      { _id: '1' },
      { $set: { asOf, refreshedAt: new Date() } },
      { upsert: true, returnDocument: 'after' },
    );

    generation += 1;
    return { asOf, ms: Date.now() - started };
  });
  queue = run.catch(() => undefined);
  return run;
}
