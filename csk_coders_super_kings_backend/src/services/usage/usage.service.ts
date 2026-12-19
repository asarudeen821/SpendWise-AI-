import { moneyOut } from '../../lib/money';
import type { TenantDb } from '../../lib/tenant';
import { App, AppSeat, Department, Employee, Recommendation, UsageDaily, UsageEvent, UsageViewState } from '../../models';
import type { UsageAppsQuery, UsagePeriod, UsageQuery } from '../../validators/usage';
import { usageGeneration } from './refresh.service';

/*
 * Usage analytics. "Seats in use" means what it means on the Licences screen: a seat someone holds that was
 * used at least once in the 30 days ending that day. Counts come from UsageDaily (refreshed nightly / on demand),
 * people counts straight from usage_events. Paid seats: what the company pays for (apps.seatsPurchased);
 * with a team filter there is no per-team purchase, so a team's paid seats are the seats its people hold.
 */

/** The share of paid seats a company aims to have in use. One constant for now; could become a setting. */
export const USAGE_TARGET = 85;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 86_400_000;

/** Rounded like the Licences screen, so both show the same figure. */
const pct = (used: number, paid: number) => (paid > 0 ? Math.round((used / paid) * 100) : 0);

// ---- dates (all YYYY-MM-DD, in UTC so nothing shifts with the server's time zone)
const parse = (d: string) => new Date(`${d}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(new Date(parse(d).getTime() + n * DAY_MS));
const monthEnd = (year: number, month: number) => iso(new Date(Date.UTC(year, month + 1, 0)));
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface SamplePoint {
  date: string;
  label: string;
}

/** The days a period is drawn at: every day for 30/90 days, each month's last day (today for this month) otherwise. */
export function samplePoints(period: UsagePeriod, asOf: string): { granularity: 'day' | 'month'; points: SamplePoint[] } {
  if (period === '30d' || period === '90d') {
    const n = period === '30d' ? 30 : 90;
    const points = Array.from({ length: n }, (_, i) => {
      const date = addDays(asOf, i - n + 1);
      const d = parse(date);
      return { date, label: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` };
    });
    return { granularity: 'day', points };
  }
  const n = period === '6m' ? 6 : 12;
  const today = parse(asOf);
  const points = Array.from({ length: n }, (_, i) => {
    const back = n - 1 - i;
    const year = today.getUTCFullYear();
    const month = today.getUTCMonth() - back;
    const first = new Date(Date.UTC(year, month, 1));
    const date = back === 0 ? asOf : monthEnd(first.getUTCFullYear(), first.getUTCMonth());
    return { date, label: MONTHS[first.getUTCMonth()] };
  });
  return { granularity: 'month', points };
}

/** "Up from 74% to 82%. Still 3 points below target." */
export function trendCaption(values: number[], target: number, hasData: boolean): string {
  if (!hasData || values.length === 0) return 'No usage recorded in this period yet.';
  const first = values[0];
  const last = values[values.length - 1];
  const move = last > first ? `Up from ${first}% to ${last}%.` : last < first ? `Down from ${first}% to ${last}%.` : `Steady at ${last}%.`;
  const gap = target - last;
  const vsTarget =
    gap > 0 ? `Still ${gap} ${gap === 1 ? 'point' : 'points'} below target.`
      : gap < 0 ? `${-gap} ${gap === -1 ? 'point' : 'points'} above target.`
        : 'On target.';
  return `${move} ${vsTarget}`;
}

// ---- cache: 5 minutes per company and question; a refresh of the view starts a new generation
const TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { value: unknown; expires: number }>();

async function cached<T>(db: TenantDb, kind: string, q: object, compute: () => Promise<T>): Promise<T> {
  const key = `${db.merchantId}|${kind}|${usageGeneration()}|${JSON.stringify(q)}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  const value = await compute();
  if (cache.size > 2000) cache.clear();
  cache.set(key, { value, expires: Date.now() + TTL_MS });
  return value;
}

/** For tests, and after an import into a company. */
export function clearUsageCache(merchantId?: string) {
  if (!merchantId) return cache.clear();
  for (const k of cache.keys()) if (k.startsWith(`${merchantId}|`)) cache.delete(k);
}

// ---- shared reads
interface Scope {
  asOf: string;
  /** Apps in scope (not retired, matching the search), with what the company pays for each. */
  apps: { id: string; name: string; paid: number; annualCost: number; held: number; teamCost: number }[];
  dept?: string;
}

async function loadScope(db: TenantDb, q: UsageQuery): Promise<Scope> {
  const [state, rawApps] = await Promise.all([
    UsageViewState.findOne({}),
    App.find(
      db.scope({
        status: { $ne: 'RETIRED' },
        ...(q.app ? { name: { $regex: escapeRegex(q.app), $options: 'i' } } : {}),
      }),
    )
      .sort({ name: 1 })
      .select('name seatsPurchased annualCost'),
  ]);
  const asOf = state?.asOf ?? new Date().toISOString().slice(0, 10);

  const heldByApp = new Map<string, number>();
  if (q.dept) {
    const deptEmps = await Employee.find(db.scope({ departmentId: q.dept })).select('_id');
    const empIds = deptEmps.map((e) => e.id);
    if (empIds.length) {
      const seats = await AppSeat.find(db.scope({ employeeId: { $in: empIds } })).select('appId');
      for (const s of seats) heldByApp.set(s.appId, (heldByApp.get(s.appId) ?? 0) + 1);
    }
  }

  const apps = rawApps
    .map((a) => {
      const paid = Number(a.seatsPurchased);
      const held = heldByApp.get(a.id) ?? 0;
      const annualCost = Number(a.annualCost);
      const perSeat = paid > 0 ? annualCost / paid : 0;
      return { id: a.id, name: a.name, paid, annualCost, held, teamCost: held * perSeat };
    })
    // with a team chosen, only apps the team holds seats of
    .filter((a) => (q.dept ? a.held > 0 : true));
  return { asOf, apps, dept: q.dept };
}

const paidOf = (s: Scope, a: Scope['apps'][number]) => (s.dept ? a.held : a.paid);

/** Active seats per app on each day asked for (from usage_daily). */
async function activeByAppAndDay(db: TenantDb, s: Scope, days: string[]) {
  const out = new Map<string, Map<string, number>>(); // day -> app -> seats
  if (s.apps.length === 0 || days.length === 0) return out;
  const rows = await UsageDaily.aggregate<{ _id: { day: string; appId: string }; seats: number }>([
    {
      $match: {
        merchantId: db.merchantId,
        day: { $in: days },
        appId: { $in: s.apps.map((a) => a.id) },
        ...(s.dept ? { departmentId: s.dept } : {}),
      },
    },
    { $group: { _id: { day: '$day', appId: '$appId' }, seats: { $sum: '$activeSeats' } } },
  ]);
  for (const r of rows) {
    if (!out.has(r._id.day)) out.set(r._id.day, new Map());
    out.get(r._id.day)!.set(r._id.appId, Number(r.seats));
  }
  return out;
}

/** Seats in use on one day. Only seats people hold are counted, as on the Licences screen. */
const seatsOn = (s: Scope, byApp: Map<string, number> | undefined) =>
  s.apps.reduce((sum, a) => sum + (byApp?.get(a.id) ?? 0), 0);

// ---- GET /api/usage/trend
export function usageTrend(db: TenantDb, q: UsageQuery) {
  return cached(db, 'trend', q, async () => {
    const s = await loadScope(db, q);
    const { granularity, points } = samplePoints(q.period, s.asOf);
    const byDay = await activeByAppAndDay(db, s, points.map((p) => p.date));
    const paidSeats = s.apps.reduce((sum, a) => sum + paidOf(s, a), 0);
    const out = points.map((p) => {
      const activeSeats = seatsOn(s, byDay.get(p.date));
      return { date: p.date, label: p.label, seatsUsedPct: pct(activeSeats, paidSeats), activeSeats, paidSeats };
    });
    const hasData = out.some((p) => p.activeSeats > 0);
    return {
      points: out,
      granularity,
      target: USAGE_TARGET,
      caption: trendCaption(out.map((p) => p.seatsUsedPct), USAGE_TARGET, hasData),
      asOf: s.asOf,
    };
  });
}

// ---- GET /api/usage/by-team
export function usageByTeam(db: TenantDb, q: UsageQuery) {
  return cached(db, 'by-team', q, async () => {
    const s = await loadScope(db, q);
    const items: {
      departmentId: string; team: string; people: number; yearlyCost: ReturnType<typeof moneyOut>;
      usedPct: number; activeSeats: number; paidSeats: number;
    }[] = [];
    if (s.apps.length === 0) return { items };
    const appIds = s.apps.map((a) => a.id);
    const { points } = samplePoints(q.period, s.asOf);
    const days = points.map((p) => p.date);

    const [depts, employees, seats, activeRows] = await Promise.all([
      Department.find(db.scope(s.dept ? { _id: s.dept } : {})).sort({ name: 1 }),
      Employee.find(db.scope({})).select('departmentId status'),
      AppSeat.find(db.scope({ appId: { $in: appIds } })).select('appId employeeId'),
      UsageDaily.aggregate<{ _id: { dept: string; appId: string; day: string }; seats: number }>([
        { $match: { merchantId: db.merchantId, day: { $in: days }, appId: { $in: appIds }, departmentId: { $ne: null } } },
        { $group: { _id: { dept: '$departmentId', appId: '$appId', day: '$day' }, seats: { $sum: '$activeSeats' } } },
      ]),
    ]);

    const peopleByDept = new Map<string, number>();
    const empDept = new Map<string, string>();
    for (const e of employees) {
      if (e.departmentId) {
        empDept.set(e.id, e.departmentId);
        if (e.status === 'ACTIVE') peopleByDept.set(e.departmentId, (peopleByDept.get(e.departmentId) ?? 0) + 1);
      }
    }

    const appById = new Map(s.apps.map((a) => [a.id, a]));
    const heldBy = new Map<string, Map<string, number>>();
    for (const seat of seats) {
      const deptId = empDept.get(seat.employeeId);
      if (!deptId) continue;
      if (!heldBy.has(deptId)) heldBy.set(deptId, new Map());
      const m = heldBy.get(deptId)!;
      m.set(seat.appId, (m.get(seat.appId) ?? 0) + 1);
    }

    const activeBy = new Map<string, number>(); // dept|day -> seats in use
    for (const r of activeRows) {
      const k = `${r._id.dept}|${r._id.day}`;
      activeBy.set(k, (activeBy.get(k) ?? 0) + Number(r.seats));
    }

    for (const t of depts) {
      const mine = heldBy.get(t.id);
      if (!mine || mine.size === 0) continue; // a team with no seats of these apps isn't shown
      let paidSeats = 0;
      let cost = 0;
      for (const [appId, n] of mine) {
        const a = appById.get(appId);
        if (!a) continue;
        paidSeats += n;
        cost += a.paid > 0 ? (n * a.annualCost) / a.paid : 0;
      }
      const series = days.map((d) => activeBy.get(`${t.id}|${d}`) ?? 0);
      const average = series.reduce((x, y) => x + y, 0) / series.length;
      items.push({
        departmentId: t.id,
        team: t.name,
        people: peopleByDept.get(t.id) ?? 0,
        yearlyCost: moneyOut(Math.round(cost)),
        usedPct: pct(average, paidSeats),
        activeSeats: series[series.length - 1],
        paidSeats,
      });
    }
    items.sort((a, b) => b.usedPct - a.usedPct || a.team.localeCompare(b.team));
    return { items };
  });
}

// ---- GET /api/usage/apps
export function usageApps(db: TenantDb, q: UsageAppsQuery) {
  return cached(db, 'apps', q, async () => {
    const s = await loadScope(db, q);
    const withSeats = s.apps.filter((a) => paidOf(s, a) > 0);
    if (withSeats.length === 0) return { items: [] };
    const { points } = samplePoints(q.period, s.asOf);
    const byDay = await activeByAppAndDay(db, s, points.map((p) => p.date));
    const last = points[points.length - 1].date;

    const ranked = withSeats
      .map((a) => {
        const paidSeats = paidOf(s, a);
        const series = points.map((p) => byDay.get(p.date)?.get(a.id) ?? 0);
        const average = series.reduce((x, y) => x + y, 0) / series.length;
        return {
          subscriptionId: a.id,
          app: a.name,
          usedPct: pct(average, paidSeats),
          activeSeats: byDay.get(last)?.get(a.id) ?? 0,
          paidSeats,
        };
      })
      .sort((x, y) => (q.order === 'asc' ? x.usedPct - y.usedPct : y.usedPct - x.usedPct) || x.app.localeCompare(y.app))
      .slice(0, q.limit);

    // The best open savings idea about each app, so "See idea" opens it
    const rankedIds = ranked.map((r) => r.subscriptionId);
    const ideas = rankedIds.length
      ? await Recommendation.find(db.scope({ status: 'OPEN', appId: { $in: rankedIds } }))
          .sort({ yearlySaving: -1, _id: 1 })
          .select('appId')
      : [];
    const ideaOf = new Map<string, string>();
    for (const i of ideas) {
      if (i.appId && !ideaOf.has(i.appId)) ideaOf.set(i.appId, i.id);
    }
    return { items: ranked.map((r) => ({ ...r, ideaId: ideaOf.get(r.subscriptionId) ?? null })) };
  });
}

// ---- GET /api/usage/summary
export function usageSummary(db: TenantDb, q: UsageQuery) {
  return cached(db, 'summary', q, async () => {
    const s = await loadScope(db, q);
    const empty = {
      kpis: {
        peopleActive: 0, peopleActiveChangePct: null as number | null, seatsUsedPct: 0, target: USAGE_TARGET,
        appsUnder50: 0, appsUnder50YearlyCost: moneyOut(0), appsPerPerson: 0,
        topTeam: null as { name: string; appsPerPerson: number } | null,
      },
      asOf: s.asOf,
    };
    if (s.apps.length === 0) return empty;
    const appIds = s.apps.map((a) => a.id);

    // People who used at least one of these apps in the last 30 days, and in the 30 days before that
    const prevStart = addDays(s.asOf, -59);
    const prevEnd = addDays(s.asOf, -30);
    const thisStart = addDays(s.asOf, -29);

    const [seats, employees, depts, events] = await Promise.all([
      AppSeat.find(db.scope({ appId: { $in: appIds } })).select('appId employeeId'),
      Employee.find(db.scope(s.dept ? { departmentId: s.dept } : {})).select('departmentId'),
      Department.find(db.scope({})).select('name'),
      UsageEvent.find(db.scope({ day: { $gte: prevStart, $lte: s.asOf }, appId: { $in: appIds } })).select('appId employeeId day'),
    ]);

    const empDeptId = new Map(employees.map((e) => [e.id, e.departmentId]));
    const deptName = new Map(depts.map((d) => [d.id, d.name]));
    const heldSeats = new Set(seats.map((st) => `${st.appId}|${st.employeeId}`));

    const nowPeople = new Set<string>();
    const prevPeople = new Set<string>();
    const teamSeats = new Map<string, Set<string>>();
    const teamPeople = new Map<string, Set<string>>();

    for (const ev of events) {
      if (!empDeptId.has(ev.employeeId)) continue;
      if (!heldSeats.has(`${ev.appId}|${ev.employeeId}`)) continue;
      if (ev.day >= thisStart && ev.day <= s.asOf) {
        nowPeople.add(ev.employeeId);
        const dId = empDeptId.get(ev.employeeId);
        const dName = dId ? deptName.get(dId) : undefined;
        if (dName) {
          if (!teamSeats.has(dName)) {
            teamSeats.set(dName, new Set());
            teamPeople.set(dName, new Set());
          }
          teamSeats.get(dName)!.add(`${ev.appId}|${ev.employeeId}`);
          teamPeople.get(dName)!.add(ev.employeeId);
        }
      } else if (ev.day >= prevStart && ev.day <= prevEnd) {
        prevPeople.add(ev.employeeId);
      }
    }

    const peopleActive = nowPeople.size;
    const before = prevPeople.size;

    const byDay = await activeByAppAndDay(db, s, [s.asOf]);
    const today = byDay.get(s.asOf);
    const paidSeats = s.apps.reduce((sum, a) => sum + paidOf(s, a), 0);
    const activeSeats = seatsOn(s, today);

    const under50 = s.apps.filter((a) => paidOf(s, a) > 0 && pct(today?.get(a.id) ?? 0, paidOf(s, a)) < 50);
    const under50Cost = under50.reduce((sum, a) => sum + (s.dept ? a.teamCost : a.annualCost), 0);

    const round1 = (n: number) => Math.round(n * 10) / 10;
    const top = [...teamPeople.entries()]
      .filter(([, ppl]) => ppl.size > 0)
      .map(([name, ppl]) => ({ name, appsPerPerson: round1(teamSeats.get(name)!.size / ppl.size) }))
      .sort((a, b) => b.appsPerPerson - a.appsPerPerson || a.name.localeCompare(b.name))[0] ?? null;

    return {
      kpis: {
        peopleActive,
        peopleActiveChangePct: before > 0 ? Math.round(((peopleActive - before) / before) * 100) : null,
        seatsUsedPct: pct(activeSeats, paidSeats),
        target: USAGE_TARGET,
        appsUnder50: under50.length,
        appsUnder50YearlyCost: moneyOut(Math.round(under50Cost)),
        appsPerPerson: peopleActive > 0 ? round1(activeSeats / peopleActive) : 0,
        topTeam: top,
      },
      asOf: s.asOf,
    };
  });
}
