import crypto from 'crypto';
import type { AnyBulkWriteOperation } from 'mongoose';
import type { TenantDb } from '../lib/tenant';
import { App, AppSeat, Department, Employee, UsageEvent } from '../models';
import type { IEmployee } from '../models/Employee';
import type { IUsageEvent } from '../models/UsageEvent';
import { LEAVER_GRACE_DAYS } from '../services/people/people.service';

export interface PeopleDemoOptions {
  /** Seats held by leavers past the grace period, topped up or trimmed to this number. */
  leaverSeats?: number;
  moved?: number;
  /** Add the People design board's five people (Acme). */
  board?: boolean;
}

interface BoardSeat {
  /** Name prefixes, first one found wins. */
  app: string[];
  /** Days since last used; null = never. */
  days: number | null;
}
interface BoardPerson {
  name: string;
  team: string;
  left?: number;
  movedFrom?: string;
  movedDaysAgo?: number;
  manager?: string;
  seats: BoardSeat[];
}

const DAY_MS = 86_400_000;
const isoDaysAgo = (days: number, now = Date.now()) => new Date(now - days * DAY_MS).toISOString().slice(0, 10);

const M365 = ['Microsoft 365'];
const SLACK = ['Slack'];
const ADOBE = ['Creative Cloud', 'Adobe'];
const BOARD: BoardPerson[] = [
  {
    name: 'Ananya R.', team: 'Design',
    seats: [{ app: ['Figma'], days: 1 }, { app: ADOBE, days: 2 }, { app: M365, days: 0 }, { app: SLACK, days: 0 }, { app: ['Miro'], days: 5 }],
  },
  {
    name: 'Karan M.', team: 'Marketing', manager: 'Priya N.',
    seats: [
      { app: ADOBE, days: 3 }, { app: M365, days: 0 }, { app: ['Miro'], days: 118 }, { app: SLACK, days: 0 },
      { app: ['Zoom'], days: 96 }, { app: ['DocuSign'], days: 140 },
    ],
  },
  {
    name: 'Neha J.', team: 'Marketing', left: 22,
    seats: [{ app: M365, days: 22 }, { app: SLACK, days: 22 }, { app: ADOBE, days: 22 }, { app: ['Zoom'], days: 22 }, { app: ['Jira'], days: 22 }],
  },
  {
    name: 'Sameer K.', team: 'Finance', movedFrom: 'Design', movedDaysAgo: 20,
    seats: [{ app: ['Figma'], days: 2 }, { app: M365, days: 0 }, { app: SLACK, days: 0 }, { app: ADOBE, days: 4 }],
  },
  {
    name: 'Divya P.', team: 'Sales',
    seats: [{ app: ['Sales Cloud', 'Salesforce'], days: 1 }, { app: M365, days: 0 }, { app: ['Zoom'], days: 100 }, { app: SLACK, days: 0 }],
  },
];

export async function addPeopleDemoData(db: TenantDb, opts: PeopleDemoOptions = {}) {
  const now = Date.now();

  // 1. Leavers: leaving date 20-90 days ago, and their seats last used that day
  const leavers = await Employee.find(db.scope({ status: 'INACTIVE', leftOn: null })).sort({ email: 1 });
  const empLeftOps: AnyBulkWriteOperation<IEmployee>[] = [];
  const leftOnByEmp = new Map<string, string>();
  leavers.forEach((e, idx) => {
    const n = idx + 1;
    const leftOn = isoDaysAgo(20 + ((n * 7) % 70), now);
    leftOnByEmp.set(e.id, leftOn);
    empLeftOps.push({ updateOne: { filter: { _id: e.id }, update: { $set: { leftOn } } } });
  });
  if (empLeftOps.length) await Employee.bulkWrite(empLeftOps);

  const allInactive = await Employee.find(db.scope({ status: 'INACTIVE', leftOn: { $ne: null } })).select('leftOn');
  if (allInactive.length) {
    const inactiveLeft = new Map(allInactive.map((e) => [e.id, e.leftOn!]));
    const leaverSeats = await AppSeat.find(db.scope({ employeeId: { $in: allInactive.map((e) => e.id) } })).select('employeeId');
    if (leaverSeats.length) {
      await AppSeat.bulkWrite(
        leaverSeats.map((s) => ({
          updateOne: {
            filter: { _id: s.id },
            update: { $set: { lastActiveAt: new Date(`${inactiveLeft.get(s.employeeId)!}T00:00:00Z`) } },
          },
        })),
      );
    }
  }

  // 2. Board people
  if (opts.board) await addBoardPeople(db, now);

  // 3. Managers: the first active person of each team leads it; team leads report to first Engineering lead
  const [activeEmps, depts] = await Promise.all([
    Employee.find(db.scope({ status: 'ACTIVE' })).sort({ email: 1 }),
    db.find(Department, {}),
  ]);
  const deptNameById = new Map(depts.map((d) => [d.id, d.name]));
  const heads = new Map<string, string>();
  let engTopId: string | null = null;
  for (const e of activeEmps) {
    if (!e.departmentId) continue;
    if (!heads.has(e.departmentId)) {
      heads.set(e.departmentId, e.id);
      if (deptNameById.get(e.departmentId) === 'Engineering' && !engTopId) engTopId = e.id;
    }
  }
  const managerOps = [];
  for (const e of activeEmps) {
    if (e.managerId) continue;
    const headId = e.departmentId ? heads.get(e.departmentId) : undefined;
    if (headId && e.id !== headId) {
      managerOps.push({ updateOne: { filter: { _id: e.id }, update: { $set: { managerId: headId } } } });
    } else if (engTopId && e.id !== engTopId) {
      managerOps.push({ updateOne: { filter: { _id: e.id }, update: { $set: { managerId: engTopId } } } });
    }
  }
  if (managerOps.length) await Employee.bulkWrite(managerOps);

  // 4. People who changed team in the last 60 days (not the board people whose names end in '.')
  const movedLimit = opts.moved ?? 38;
  const sortedDepts = [...depts].sort((a, b) => a.name.localeCompare(b.name));
  const moveCandidates = activeEmps.filter((e) => !e.previousDepartmentId && !e.name.endsWith('.'));
  const moveOps = [];
  for (let i = 0; i < moveCandidates.length; i += 1) {
    const n = i + 1;
    if (n % 97 !== 5 || n > 97 * movedLimit) continue;
    const e = moveCandidates[i]!;
    const others = sortedDepts.filter((d) => d.id !== e.departmentId);
    if (others.length === 0) continue;
    const picked = others[(n - 1) % others.length]!;
    moveOps.push({
      updateOne: {
        filter: { _id: e.id },
        update: {
          $set: {
            previousDepartmentId: picked.id,
            teamChangedAt: new Date(now - (3 + ((n * 7) % 57)) * DAY_MS),
          },
        },
      },
    });
  }
  if (moveOps.length) await Employee.bulkWrite(moveOps);

  // 5. Old email aliases & sources
  const allEmps = await Employee.find(db.scope({})).sort({ email: 1 }).select('email aliases');
  const aliasOps = allEmps.map((e, i) => {
    const n = i + 1;
    const aliases = n % 20 === 3 ? [`old.${e.email}`] : e.aliases;
    const source = n % 33 === 0 ? 'SSO' : n % 50 === 1 ? 'IMPORT' : 'HR';
    return { updateOne: { filter: { _id: e.id }, update: { $set: { aliases, source } } } };
  });
  if (aliasOps.length) await Employee.bulkWrite(aliasOps);

  // 6. Top up or trim leaver seats
  if (opts.leaverSeats !== undefined) await topUpLeaverSeats(db, opts.leaverSeats, now);
}

/** Seats held by people who left more than the grace period ago, made exactly `target`. */
async function topUpLeaverSeats(db: TenantDb, target: number, now: number) {
  const cutoffIso = isoDaysAgo(LEAVER_GRACE_DAYS, now);
  const [leavers, apps, seats] = await Promise.all([
    Employee.find(db.scope({ status: 'INACTIVE' })).sort({ email: 1 }).select('name leftOn'),
    App.find(db.scope({ status: { $ne: 'RETIRED' } })).sort({ name: 1 }).select('name'),
    db.find(AppSeat, {}),
  ]);

  const leaverById = new Map(leavers.map((e) => [e.id, e]));
  const liveAppIds = new Set(apps.map((a) => a.id));

  const heldSeats: AppSeat[] = [];
  const seatCountByApp = new Map<string, number>();
  const existingPair = new Set<string>();
  for (const s of seats) {
    seatCountByApp.set(s.appId, (seatCountByApp.get(s.appId) ?? 0) + 1);
    existingPair.add(`${s.appId}|${s.employeeId}`);
    const emp = leaverById.get(s.employeeId);
    if (!emp || !liveAppIds.has(s.appId)) continue;
    if (!emp.leftOn || emp.leftOn <= cutoffIso) heldSeats.push(s);
  }

  const missing = target - heldSeats.length;
  if (missing > 0) {
    const rankedApps = [...apps].sort(
      (a, b) => (seatCountByApp.get(b.id) ?? 0) - (seatCountByApp.get(a.id) ?? 0) || a.name.localeCompare(b.name),
    );
    const pastGrace = leavers.filter((e) => e.leftOn && e.leftOn <= cutoffIso && !e.name.endsWith('.'));
    const fresh: Record<string, unknown>[] = [];
    for (const app of rankedApps) {
      for (const emp of pastGrace) {
        if (fresh.length >= missing) break;
        if (existingPair.has(`${app.id}|${emp.id}`)) continue;
        existingPair.add(`${app.id}|${emp.id}`);
        fresh.push({
          appId: app.id,
          employeeId: emp.id,
          assignedAt: new Date(now - 400 * DAY_MS),
          lastActiveAt: new Date(`${emp.leftOn!}T00:00:00Z`),
        });
      }
      if (fresh.length >= missing) break;
    }
    if (fresh.length) await db.insertMany(AppSeat, fresh);
  } else if (missing < 0) {
    const deletable = heldSeats
      .filter((s) => !leaverById.get(s.employeeId)?.name.endsWith('.'))
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, -missing);
    if (deletable.length) await db.deleteMany(AppSeat, { _id: { $in: deletable.map((s) => s.id) } });
  }
}

async function addBoardPeople(db: TenantDb, now: number) {
  const depts = new Map((await db.find(Department, {})).map((d) => [d.name, d.id]));
  const deptId = async (name: string) => {
    const hit = depts.get(name);
    if (hit) return hit;
    const created = await db.create(Department, { name });
    depts.set(name, created.id);
    return created.id;
  };

  const firstEmp = await Employee.findOne(db.scope({})).sort({ email: 1 }).select('email');
  const domain = firstEmp?.email.split('@')[1] ?? 'acme.example';
  const used = new Set<string>();
  const takePerson = async (status: 'ACTIVE' | 'INACTIVE') => {
    const candidates = await Employee.find(
      db.scope({ status, name: { $not: /\.$/ } }),
    )
      .sort({ email: 1 })
      .skip(3)
      .limit(20)
      .select('_id');
    const row = candidates.find((r) => !used.has(r.id))!;
    used.add(row.id);
    return row.id;
  };

  // Karan's manager first
  const priya = await takePerson('ACTIVE');
  const marketing = await deptId('Marketing');
  await db.updateOne(Employee, { _id: priya }, { $set: { name: 'Priya N.', email: `priya.n@${domain}`, departmentId: marketing } });

  const liveApps = await App.find(db.scope({ status: { $ne: 'RETIRED' } })).sort({ annualCost: -1 }).select('name annualCost');

  for (const b of BOARD) {
    const id = await takePerson(b.left ? 'INACTIVE' : 'ACTIVE');
    const dept = await deptId(b.team);
    const email = `${b.name.split(' ')[0]!.toLowerCase()}@${domain}`;
    await db.updateOne(
      Employee,
      { _id: id },
      {
        $set: {
          name: b.name,
          email,
          departmentId: dept,
          ...(b.left !== undefined ? { leftOn: isoDaysAgo(b.left, now) } : {}),
          previousDepartmentId: b.movedFrom ? await deptId(b.movedFrom) : null,
          teamChangedAt: b.movedDaysAgo !== undefined ? new Date(now - b.movedDaysAgo * DAY_MS) : null,
          managerId: b.manager ? priya : null,
        },
      },
    );
    await db.deleteMany(AppSeat, { employeeId: id });

    const assignedApps = new Set<string>();
    const newSeats: Record<string, unknown>[] = [];
    for (const s of b.seats) {
      let matchedApp: App | undefined;
      for (const pat of s.app) {
        const lower = pat.toLowerCase();
        matchedApp = liveApps.find((a) => !assignedApps.has(a.id) && a.name.toLowerCase().startsWith(lower));
        if (matchedApp) break;
      }
      if (!matchedApp) continue;
      assignedApps.add(matchedApp.id);
      newSeats.push({
        appId: matchedApp.id,
        employeeId: id,
        assignedAt: new Date(now - 300 * DAY_MS),
        lastActiveAt: s.days === null ? null : new Date(now - s.days * DAY_MS),
      });
    }
    if (newSeats.length) await db.insertMany(AppSeat, newSeats);
  }
}

/**
 * After seedUsage, so the board people read as on the design board:
 * - their seats used in the last 30 days are used every few days (In use), whatever seedUsage's start date was;
 * - Karan uses Adobe only now and then ("Rarely used"): 2 days of use in 90, the last one 3 days ago.
 */
export async function finishBoardUsage(db: TenantDb) {
  const now = Date.now();
  const cutoff30 = new Date(now - 30 * DAY_MS);
  const boardEmps = await Employee.find(db.scope({ name: /\.$/, status: 'ACTIVE' })).select('_id name');
  const boardIds = boardEmps.map((e) => e.id);

  if (boardIds.length) {
    const seats = await AppSeat.find(db.scope({ employeeId: { $in: boardIds }, lastActiveAt: { $gte: cutoff30 } })).select('appId employeeId lastActiveAt');
    const ops: AnyBulkWriteOperation<IUsageEvent>[] = [];
    for (const s of seats) {
      if (!s.lastActiveAt) continue;
      const lastMs = s.lastActiveAt.getTime();
      for (let k = 0; k < 30; k += 1) {
        const day = new Date(lastMs - 3 * k * DAY_MS).toISOString().slice(0, 10);
        ops.push({
          updateOne: {
            filter: { merchantId: db.merchantId, appId: s.appId, employeeId: s.employeeId, day },
            update: {
              $setOnInsert: {
                _id: crypto.randomUUID(),
                merchantId: db.merchantId,
                appId: s.appId,
                employeeId: s.employeeId,
                day,
                usedAt: new Date(`${day}T12:00:00Z`),
                actions: 3,
                source: 'SEED',
                createdBy: null,
              } as unknown as IUsageEvent,
            },
            upsert: true,
          },
        });
      }
    }
    if (ops.length) await UsageEvent.bulkWrite(ops, { ordered: false });
  }

  const karan = boardEmps.find((e) => e.name === 'Karan M.');
  if (karan) {
    const adobeApps = await App.find(db.scope({ name: { $regex: /^(Creative Cloud|Adobe)/i } })).select('_id');
    const adobeIds = adobeApps.map((a) => a.id);
    if (adobeIds.length) {
      await db.deleteMany(UsageEvent, { employeeId: karan.id, appId: { $in: adobeIds } });
      const inserts: Record<string, unknown>[] = [];
      for (const appId of adobeIds) {
        if (!(await db.findOne(AppSeat, { employeeId: karan.id, appId }))) continue;
        for (const d of [3, 41]) {
          const day = isoDaysAgo(d, now);
          inserts.push({
            appId,
            employeeId: karan.id,
            day,
            usedAt: new Date(`${day}T12:00:00Z`),
            actions: 2,
            source: 'SEED',
          });
        }
      }
      if (inserts.length) await db.insertMany(UsageEvent, inserts);
    }
  }
}
