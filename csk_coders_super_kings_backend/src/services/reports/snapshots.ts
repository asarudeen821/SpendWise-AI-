import crypto from 'crypto';
import type { TenantDb } from '../../lib/tenant';
import { App, AppSeat, Contract, Department, Employee, MetricSnapshot } from '../../models';
import { SNAPSHOT_KEYS, type SnapshotKey } from '../../models/MetricSnapshot';

export type Values = Record<SnapshotKey, number>;
/** Company-wide values under key `null`, each team under its department id. */
export type Measured = Map<string | null, Values>;

const ACTIVE_DAYS = 30; // a seat opened in the last 30 days counts as in use
const RENEWAL_WINDOW_DAYS = 90;
const DAY_MS = 86_400_000;

const empty = (): Values => Object.fromEntries(SNAPSHOT_KEYS.map((k) => [k, 0])) as Values;

/** "2026-12-05" in India time (the company's working day). */
export const istDate = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);

const addDaysIso = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * The pilot numbers as they are now: per team (department) and for the whole company.
 * Team numbers come from the seats the team's people hold; company numbers from the apps themselves
 * (every seat paid for, used or not, as on the dashboard).
 */
export async function measure(db: TenantDb, now = new Date()): Promise<Measured> {
  const activeCutoff = new Date(now.getTime() - ACTIVE_DAYS * DAY_MS);
  const todayIso = now.toISOString().slice(0, 10);
  const windowEndIso = addDaysIso(todayIso, RENEWAL_WINDOW_DAYS);

  const [departments, apps, seats, employees, contracts] = await Promise.all([
    Department.find(db.scope({})).select('_id'),
    App.find(db.scope({ status: { $ne: 'RETIRED' } })).select('annualCost seatsPurchased'),
    AppSeat.find(db.scope({})).select('appId employeeId lastActiveAt assignedAt'),
    Employee.find(db.scope({})).select('departmentId'),
    Contract.find(db.scope({})).select('appId inApproval noticeDays renewalDate endDate'),
  ]);

  const appById = new Map(apps.map((a) => [a.id, a]));
  const empDept = new Map(employees.map((e) => [e.id, e.departmentId ?? null]));

  let companySpend = 0;
  let companySeats = 0;
  for (const a of apps) {
    companySpend += a.annualCost;
    companySeats += a.seatsPurchased;
  }

  let companyActive = 0;
  let companyFresh = 0;
  const teamStats = new Map<string, { spend: number; seats: number; active: number; fresh: number }>();
  const appDepts = new Map<string, Set<string>>();

  for (const s of seats) {
    const a = appById.get(s.appId);
    if (!a) continue;
    const isActive = Boolean(s.lastActiveAt && s.lastActiveAt.getTime() >= activeCutoff.getTime());
    const isFresh = Boolean(s.assignedAt && s.assignedAt.getTime() >= activeCutoff.getTime());
    if (isActive) companyActive += 1;
    if (isFresh) companyFresh += 1;

    const dept = empDept.get(s.employeeId);
    if (dept) {
      if (!appDepts.has(s.appId)) appDepts.set(s.appId, new Set());
      appDepts.get(s.appId)!.add(dept);

      const per = a.seatsPurchased > 0 ? a.annualCost / a.seatsPurchased : 0;
      const cur = teamStats.get(dept) ?? { spend: 0, seats: 0, active: 0, fresh: 0 };
      cur.spend += per;
      cur.seats += 1;
      if (isActive) cur.active += 1;
      if (isFresh) cur.fresh += 1;
      teamStats.set(dept, cur);
    }
  }

  let companyDue = 0;
  let companyOnTime = 0;
  const teamRenewals = new Map<string, { due: number; onTime: number }>();

  for (const c of contracts) {
    const renews = c.renewalDate ?? c.endDate;
    if (!renews || renews < todayIso || renews > windowEndIso) continue;
    const deadline = addDaysIso(renews, -(c.noticeDays ?? 0));
    const onTime = Boolean(c.inApproval || deadline >= todayIso);
    companyDue += 1;
    if (onTime) companyOnTime += 1;
    if (c.appId) {
      const depts = appDepts.get(c.appId);
      if (depts) {
        for (const dept of depts) {
          const cur = teamRenewals.get(dept) ?? { due: 0, onTime: 0 };
          cur.due += 1;
          if (onTime) cur.onTime += 1;
          teamRenewals.set(dept, cur);
        }
      }
    }
  }

  const out: Measured = new Map();
  out.set(null, {
    SPEND: companySpend,
    SEATS: companySeats,
    SEATS_ACTIVE: companyActive,
    SEATS_UNUSED: Math.max(companySeats - companyActive, 0),
    SEATS_NEW: companyFresh,
    RENEWALS_DUE: companyDue,
    RENEWALS_ON_TIME: companyOnTime,
  });

  // Every team gets a row, so a team with no seats still has a history (of zeros)
  for (const d of departments) out.set(d.id, empty());
  for (const [dept, t] of teamStats) {
    out.set(dept, {
      ...empty(),
      SPEND: Math.round(t.spend * 100) / 100,
      SEATS: t.seats,
      SEATS_ACTIVE: t.active,
      SEATS_UNUSED: t.seats - t.active,
      SEATS_NEW: t.fresh,
    });
  }
  for (const [dept, r] of teamRenewals) {
    const v = out.get(dept) ?? empty();
    out.set(dept, { ...v, RENEWALS_DUE: r.due, RENEWALS_ON_TIME: r.onTime });
  }
  return out;
}

/** Save today's numbers (run nightly). Running twice on one day keeps the latest numbers. */
export async function writeSnapshots(db: TenantDb, now = new Date(), measured?: Measured) {
  const values = measured ?? (await measure(db, now));
  const date = istDate(now);
  const rows: { dept: string | null; key: SnapshotKey; value: number }[] = [];
  for (const [dept, v] of values) for (const key of SNAPSHOT_KEYS) rows.push({ dept, key, value: v[key] });
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    await MetricSnapshot.bulkWrite(
      part.map((r) => ({
        updateOne: {
          filter: { merchantId: db.merchantId, date, departmentId: r.dept, key: r.key },
          update: {
            $set: { value: r.value },
            $setOnInsert: { _id: crypto.randomUUID(), merchantId: db.merchantId, date, departmentId: r.dept, key: r.key },
          },
          upsert: true,
        },
      })),
    );
  }
  return { date, rows: rows.length };
}

/**
 * The saved numbers on the last day on or before `date` (within `maxAgeDays`) that has them for every one of
 * `departmentIds` (or company-wide when empty), added up. null when there is no such day.
 */
export async function snapshotOn(
  db: TenantDb,
  date: string,
  departmentIds: string[],
  maxAgeDays = 31,
): Promise<{ date: string; values: Values } | null> {
  const teams = departmentIds.length > 0;
  const minDate = addDaysIso(date, -maxAgeDays);
  const docs = await MetricSnapshot.find(
    db.scope({
      date: { $gt: minDate, $lte: date },
      departmentId: teams ? { $in: departmentIds } : null,
    }),
  ).sort({ date: -1 });
  if (docs.length === 0) return null;

  const needed = teams ? departmentIds.length : 1;
  const byDate = new Map<string, { depts: Set<string>; values: Values }>();
  for (const d of docs) {
    let entry = byDate.get(d.date);
    if (!entry) {
      entry = { depts: new Set(), values: empty() };
      byDate.set(d.date, entry);
    }
    entry.depts.add(d.departmentId ?? '__COMPANY__');
    if (d.key in entry.values) entry.values[d.key] += Number(d.value);
  }

  for (const [dt, entry] of byDate) {
    if (entry.depts.size === needed) {
      return { date: dt, values: entry.values };
    }
  }
  return null;
}

/** Add up the measured values of the chosen teams (or take the company's). */
export function pick(measured: Measured, departmentIds: string[]): Values {
  if (departmentIds.length === 0) return measured.get(null) ?? empty();
  const sum = empty();
  for (const id of departmentIds) {
    const v = measured.get(id);
    if (v) for (const k of SNAPSHOT_KEYS) sum[k] += v[k];
  }
  return sum;
}
