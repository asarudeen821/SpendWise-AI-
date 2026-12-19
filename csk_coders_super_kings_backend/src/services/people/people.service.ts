import { notFound, validation } from '../../lib/errors';
import { formatInr, moneyOut } from '../../lib/money';
import type { TenantDb } from '../../lib/tenant';
import { App, AppSeat, Department, Employee, Recommendation, SeatRequest, Subscription, UsageEvent } from '../../models';
import type { PeopleListQuery } from '../../validators/people';

export const LEAVER_GRACE_DAYS = 7;
const RARELY_MAX_DAYS = 4;
const MOVED_WITHIN_DAYS = 90;
const DAY_MS = 86_400_000;

export type PeopleFilter = 'unused' | 'left_with_seats' | 'moved' | 'inactive30';
export type PersonTag = 'LEFT' | 'MOVED' | 'UNUSED' | 'ALL_IN_USE';
export type SeatUsage = 'IN_USE' | 'RARELY_USED' | 'NOT_USED';
export type SeatAction = 'KEEP' | 'SUGGEST_REMOVING' | 'REMOVE_SEAT' | 'REASSIGN';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const toDate = (d: string | Date) => (typeof d === 'string' ? new Date(`${d.slice(0, 10)}T00:00:00Z`) : d);
export const dayMonth = (d: string | Date) => {
  const x = toDate(d);
  return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`;
};
export const fullDate = (d: string | Date) => `${dayMonth(d)} ${toDate(d).getUTCFullYear()}`;

export const initialsOf = (name: string) => {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]![0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1]![0] ?? '' : parts[0]![1] ?? '';
  return `${first}${last}`.toUpperCase();
};
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const encodeCursor = (name: string, id: string) => Buffer.from(JSON.stringify([name, id])).toString('base64url');
function decodeCursor(cursor: string): { name: string; id: string } {
  try {
    const [name, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown[];
    if (typeof name !== 'string' || typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error();
    return { name, id };
  } catch {
    throw validation({ cursor: 'Invalid cursor' });
  }
}

const tagOf = (r: { status: string; moved: boolean; unused: number }): PersonTag =>
  r.status === 'LEFT' ? 'LEFT' : r.moved ? 'MOVED' : Number(r.unused) > 0 ? 'UNUSED' : 'ALL_IN_USE';

function seatUsageOf(lastActiveAt: Date | null, days90: number, cutoff90: number): SeatUsage {
  if (!lastActiveAt || lastActiveAt.getTime() < cutoff90) return 'NOT_USED';
  if (days90 > 0 && days90 <= RARELY_MAX_DAYS) return 'RARELY_USED';
  return 'IN_USE';
}

export async function listPeople(db: TenantDb, q: PeopleListQuery) {
  const now = Date.now();
  const cutoff90Date = new Date(now - 90 * DAY_MS);
  const cutoff90Str = cutoff90Date.toISOString().slice(0, 10);
  const cutoff30 = now - 30 * DAY_MS;
  const leaverGraceDate = new Date(now - LEAVER_GRACE_DAYS * DAY_MS).toISOString().slice(0, 10);

  const [employees, departments, apps, seats, usageCounts] = await Promise.all([
    db.find(Employee).lean(),
    db.find(Department).select('_id name').lean(),
    db.find(App, { status: { $ne: 'RETIRED' } }).select('_id name annualCost seatsPurchased ownerUserId').lean(),
    db.find(AppSeat).select('employeeId appId lastActiveAt').lean(),
    UsageEvent.aggregate<{ _id: { employeeId: string; appId: string }; days: number }>([
      { $match: { merchantId: db.merchantId, day: { $gt: cutoff90Str } } },
      { $group: { _id: { employeeId: '$employeeId', appId: '$appId' }, days: { $sum: 1 } } },
    ]),
  ]);

  const deptById = new Map(departments.map((d) => [d._id, d.name]));
  const appById = new Map(apps.map((a) => [a._id, a]));
  const seatUse = new Map(usageCounts.map((u) => [`${u._id.employeeId}|${u._id.appId}`, u.days]));

  const empStats = new Map<string, { apps: number; cost: number; unused: number; lastUsed: number | null }>();
  for (const s of seats) {
    const app = appById.get(s.appId);
    if (!app) continue;
    const cost = app.seatsPurchased > 0 ? Number(app.annualCost) / app.seatsPurchased : 0;
    const days = seatUse.get(`${s.employeeId}|${s.appId}`) ?? 0;
    const lastActive = s.lastActiveAt ? new Date(s.lastActiveAt) : null;
    const usage = seatUsageOf(lastActive, days, cutoff90Date.getTime());

    const cur = empStats.get(s.employeeId) ?? { apps: 0, cost: 0, unused: 0, lastUsed: null };
    cur.apps += 1;
    cur.cost += cost;
    if (usage !== 'IN_USE') cur.unused += 1;
    if (lastActive) {
      const t = lastActive.getTime();
      if (cur.lastUsed === null || t > cur.lastUsed) cur.lastUsed = t;
    }
    empStats.set(s.employeeId, cur);
  }

  const all = employees.map((e) => {
    const st = empStats.get(e._id) ?? { apps: 0, cost: 0, unused: 0, lastUsed: null };
    const team = e.departmentId ? (deptById.get(e.departmentId) ?? null) : null;
    const status = e.status === 'INACTIVE' ? ('LEFT' as const) : ('ACTIVE' as const);
    const leftDate = e.leftOn ?? e.leftAt ?? null;
    const leftWithSeats =
      e.status === 'INACTIVE' && (leftDate === null || leftDate <= leaverGraceDate) && st.apps > 0;
    const moved = Boolean(e.previousDepartmentId && e.teamChangedAt && new Date(e.teamChangedAt).getTime() >= cutoff90Date.getTime());
    const inactive30 = e.status === 'ACTIVE' && st.apps > 0 && (st.lastUsed === null || st.lastUsed < cutoff30);
    return {
      id: e._id,
      name: e.name,
      email: e.email,
      aliases: e.aliases ?? [],
      team,
      status,
      apps: st.apps,
      cost: st.cost,
      unused: st.unused,
      lastUsed: st.lastUsed,
      leftWithSeats,
      moved,
      inactive30,
      sortName: e.name.toLowerCase(),
    };
  });

  const searchLower = q.search?.toLowerCase() ?? null;
  const matchesSearch = (p: (typeof all)[number]) => {
    if (!searchLower) return true;
    return (
      p.name.toLowerCase().includes(searchLower) ||
      p.email.toLowerCase().includes(searchLower) ||
      (p.team ?? '').toLowerCase().includes(searchLower) ||
      p.aliases.some((al) => al.toLowerCase().includes(searchLower))
    );
  };
  const matchesFilter = (p: (typeof all)[number]) => {
    if (!q.filter) return true;
    if (q.filter === 'unused') return p.status === 'ACTIVE' && p.unused > 0;
    if (q.filter === 'left_with_seats') return p.leftWithSeats;
    if (q.filter === 'moved') return p.moved;
    return p.inactive30;
  };

  const searched = all.filter(matchesSearch);
  const filtered = searched
    .filter(matchesFilter)
    .sort((a, b) => a.sortName.localeCompare(b.sortName) || a.id.localeCompare(b.id));

  const after = q.cursor ? decodeCursor(q.cursor) : null;
  const afterFiltered = after
    ? filtered.filter((p) => p.sortName > after.name || (p.sortName === after.name && p.id > after.id))
    : filtered;

  const page = afterFiltered.slice(0, q.limit);
  const hasMore = afterFiltered.length > q.limit;
  const last = page[page.length - 1];

  return {
    items: page.map((r) => ({
      id: r.id,
      name: r.name,
      initials: initialsOf(r.name),
      team: r.team,
      appsCount: r.apps,
      yearlyCost: moneyOut(Math.round(r.cost)),
      status: r.status,
      tag: tagOf(r),
    })),
    nextCursor: hasMore && last ? encodeCursor(last.sortName, last.id) : null,
    total: filtered.length,
    header: {
      people: all.length,
      activeThisMonth: all.filter((p) => p.lastUsed !== null && p.lastUsed >= cutoff30).length,
    },
    counts: {
      all: all.length,
      unused: all.filter((p) => p.status === 'ACTIVE' && p.unused > 0).length,
      leftWithSeats: all.filter((p) => p.leftWithSeats).length,
      moved: all.filter((p) => p.moved).length,
      inactive30: all.filter((p) => p.inactive30).length,
    },
    sampleData: false,
  };
}

export interface PersonApp {
  subscriptionId: string;
  app: string;
  plan: string;
  lastUsedAt: string | null;
  lastUsedDays: number | null;
  cost: { value: number; formatted: string };
  usage: SeatUsage;
  action: SeatAction;
  waiting: number;
  ownerUserId: string | null;
  idea: { id: string; status: string } | null;
}

export async function getPerson(db: TenantDb, id: string) {
  const emp = await db.findById(Employee, id).lean();
  if (!emp) throw notFound('Person not found');

  const now = Date.now();
  const cutoff90Date = new Date(now - 90 * DAY_MS);
  const cutoff90Str = cutoff90Date.toISOString().slice(0, 10);

  const [dept, prevDept, manager, seats, apps, subs, usageCounts, openRequests, recs, allEmployees] = await Promise.all([
    emp.departmentId ? db.findById(Department, emp.departmentId).select('name').lean() : Promise.resolve(null),
    emp.previousDepartmentId ? db.findById(Department, emp.previousDepartmentId).select('name').lean() : Promise.resolve(null),
    emp.managerId ? db.findById(Employee, emp.managerId).select('name').lean() : Promise.resolve(null),
    db.find(AppSeat, { employeeId: id }).lean(),
    db.find(App, { status: { $ne: 'RETIRED' } }).lean(),
    db.find(Subscription).select('appId plan').lean(),
    UsageEvent.aggregate<{ _id: string; days: number }>([
      { $match: { merchantId: db.merchantId, employeeId: id, day: { $gt: cutoff90Str } } },
      { $group: { _id: '$appId', days: { $sum: 1 } } },
    ]),
    db.find(SeatRequest, { status: 'OPEN' }).select('appId').lean(),
    db.find(Recommendation, { status: { $in: ['OPEN', 'IN_APPROVAL', 'APPROVED'] } }).select('_id fingerprint status').lean(),
    db.find(Employee, { _id: { $ne: id }, status: 'ACTIVE', departmentId: emp.departmentId ?? null }).select('_id').lean(),
  ]);

  const appById = new Map(apps.map((a) => [a._id, a]));
  const subPlanByApp = new Map(subs.map((s) => [s.appId, s.plan]));
  const useDaysByApp = new Map(usageCounts.map((u) => [u._id, u.days]));
  const waitingByApp = new Map<string, number>();
  for (const r of openRequests) waitingByApp.set(r.appId, (waitingByApp.get(r.appId) ?? 0) + 1);
  const recByFp = new Map(recs.map((r) => [r.fingerprint, r]));

  const deptMateIds = allEmployees.map((e) => e._id);
  const teamSeatApps = deptMateIds.length && seats.length
    ? new Set(
        (await db.find(AppSeat, { appId: { $in: seats.map((s) => s.appId) }, employeeId: { $in: deptMateIds } }).select('appId').lean()).map(
          (s) => s.appId,
        ),
      )
    : new Set<string>();

  const left = emp.status === 'INACTIVE';
  const moved =
    Boolean(prevDept?.name) &&
    emp.teamChangedAt !== null &&
    now - new Date(emp.teamChangedAt).getTime() <= MOVED_WITHIN_DAYS * DAY_MS;

  const usageRank: Record<SeatUsage, number> = { NOT_USED: 0, RARELY_USED: 1, IN_USE: 2 };

  const personApps: PersonApp[] = seats
    .map((s): PersonApp | null => {
      const app = appById.get(s.appId);
      if (!app) return null;
      const costNum = app.seatsPurchased > 0 ? Number(app.annualCost) / app.seatsPurchased : 0;
      const lastActive = s.lastActiveAt ? new Date(s.lastActiveAt) : null;
      const usage = seatUsageOf(lastActive, useDaysByApp.get(app._id) ?? 0, cutoff90Date.getTime());
      const waiting = waitingByApp.get(app._id) ?? 0;
      const teamUses = teamSeatApps.has(app._id);
      const action: SeatAction = left
        ? waiting > 0 ? 'REASSIGN' : 'REMOVE_SEAT'
        : moved && !teamUses
          ? 'REASSIGN'
          : usage === 'IN_USE' ? 'KEEP' : 'SUGGEST_REMOVING';
      const lastUsedAt = lastActive ? lastActive.toISOString() : null;
      const idea = recByFp.get(`p:${id}:${app._id}`);
      return {
        subscriptionId: app._id,
        app: app.name,
        plan: subPlanByApp.get(app._id) ?? 'Standard',
        lastUsedAt,
        lastUsedDays: lastActive ? Math.max(0, Math.floor((now - lastActive.getTime()) / DAY_MS)) : null,
        cost: moneyOut(Math.round(costNum)),
        usage,
        action,
        waiting,
        ownerUserId: app.ownerUserId ?? null,
        idea: idea ? { id: idea._id, status: idea.status } : null,
      };
    })
    .filter((x): x is PersonApp => x !== null)
    .sort((a, b) => usageRank[a.usage] - usageRank[b.usage] || b.cost.value - a.cost.value || a.app.localeCompare(b.app));

  const yearlyCost = personApps.reduce((n, a) => n + a.cost.value, 0);
  const unused = personApps.filter((a) => a.usage !== 'IN_USE');
  const unusedCost = unused.reduce((n, a) => n + a.cost.value, 0);
  const freeable = personApps.filter((a) => a.action !== 'KEEP' && (!a.idea || a.idea.status === 'OPEN'));
  const freeableSaving = freeable.reduce((n, a) => n + a.cost.value, 0);

  const leftOn = emp.leftOn ?? emp.leftAt ?? null;
  const tag: PersonTag = left ? 'LEFT' : moved ? 'MOVED' : unused.length > 0 ? 'UNUSED' : 'ALL_IN_USE';
  const statusLabel = left
    ? leftOn ? `Left on ${fullDate(leftOn)}` : 'Left the company'
    : moved ? `Moved from ${prevDept!.name}` : 'Active';

  return {
    person: {
      id: emp._id,
      name: emp.name,
      initials: initialsOf(emp.name),
      email: emp.email,
      aliases: emp.aliases ?? [],
      team: dept?.name ?? null,
      departmentId: emp.departmentId ?? null,
      manager: emp.managerId && manager ? { id: emp.managerId, name: manager.name } : null,
      status: left ? ('LEFT' as const) : ('ACTIVE' as const),
      leftOn,
      previousTeam: moved ? prevDept!.name : null,
      teamChangedAt: moved && emp.teamChangedAt ? new Date(emp.teamChangedAt).toISOString() : null,
      source: emp.source,
    },
    tag,
    statusLabel,
    banner: bannerFor({
      name: emp.name,
      left,
      leftOn,
      moved,
      previousTeam: prevDept?.name ?? null,
      team: dept?.name ?? null,
      apps: personApps,
      yearlyCost,
    }),
    kpis: { apps: personApps.length, yearlyCost: moneyOut(yearlyCost), unused: { count: unused.length, yearlyCost: moneyOut(unusedCost) } },
    apps: personApps,
    freeable: { count: freeable.length, yearlySaving: moneyOut(freeableSaving), subscriptionIds: freeable.map((a) => a.subscriptionId) },
  };
}

export function bannerFor(x: {
  name: string; left: boolean; leftOn: string | null; moved: boolean; previousTeam: string | null; team: string | null;
  apps: PersonApp[]; yearlyCost: number;
}): string | null {
  const first = firstName(x.name);
  if (x.left) {
    if (x.apps.length === 0) return null;
    const when = x.leftOn ? `Left on ${dayMonth(x.leftOn)}` : 'Left the company';
    return `${when} but still has ${plural(x.apps.length, 'seat')} worth ${formatInr(x.yearlyCost)} a year.`;
  }
  const removable = x.apps.filter((a) => a.action !== 'KEEP');
  const saving = removable.reduce((n, a) => n + a.cost.value, 0);
  if (x.moved) {
    const old = x.apps.filter((a) => a.action === 'REASSIGN');
    if (old.length === 0) return `${first} moved from ${x.previousTeam} to ${x.team ?? 'another team'}. Every app they hold is used in the new team.`;
    return `${first} moved from ${x.previousTeam} to ${x.team ?? 'another team'}. Nobody else there uses ${old.map((a) => a.app).join(', ')}; giving ${old.length === 1 ? 'that seat' : 'those seats'} back saves ${formatInr(old.reduce((n, a) => n + a.cost.value, 0))} a year.`;
  }
  if (removable.length === 0) return null;
  const idle = removable.filter((a) => a.usage === 'NOT_USED').sort((a, b) => (b.lastUsedDays ?? 1e9) - (a.lastUsedDays ?? 1e9))[0];
  const lead = idle
    ? idle.lastUsedDays === null ? `${first} has never used ${idle.app}.` : `${first} hasn't used ${idle.app} in ${idle.lastUsedDays} days.`
    : `${first} rarely uses ${removable.map((a) => a.app).join(', ')}.`;
  return `${lead} Removing ${plural(removable.length, 'unused seat')} saves ${formatInr(saving)} a year.`;
}
