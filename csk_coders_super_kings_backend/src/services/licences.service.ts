import { conflict, notFound, unprocessable } from '../lib/errors';
import { formatInr } from '../lib/money';
import type { TenantDb } from '../lib/tenant';
import { App, AppSeat, Saving, SeatRequest } from '../models';
import type { CreateRecommendationInput, PoolQuery } from '../validators/licences';
import { getSaving, serializeSaving } from './savings.service';

export type NextStepKind = 'GIVE_TO_WAITING' | 'REDUCE_UNASSIGNED' | 'SEE_IDLE' | 'NONE';

const REDUCE_FROM = 5;
const MANY_IDLE_SHARE = 0.1;
const DAY = 24 * 3600 * 1000;

interface PoolRow {
  id: string;
  name: string;
  paid: number;
  assigned: number;
  active: number;
  waiting: number;
  annual_cost: number;
}

export function bestNextStep(p: { waiting: number; unassigned: number; idle: number }): { kind: NextStepKind; count: number } {
  const reusable = p.unassigned + p.idle;
  if (p.waiting > 0 && reusable > 0) return { kind: 'GIVE_TO_WAITING', count: Math.min(p.waiting, reusable) };
  if (p.unassigned >= REDUCE_FROM) return { kind: 'REDUCE_UNASSIGNED', count: p.unassigned };
  if (p.idle > 0) return { kind: 'SEE_IDLE', count: p.idle };
  return { kind: 'NONE', count: 0 };
}

const toItem = (r: PoolRow) => {
  const paid = Number(r.paid);
  const assigned = Number(r.assigned);
  const active = Math.min(Number(r.active), assigned);
  const idle = assigned - active;
  const unassigned = Math.max(paid - assigned, 0);
  const waiting = Number(r.waiting);
  const perSeat = paid > 0 ? Number(r.annual_cost) / paid : 0;
  return {
    id: r.id,
    name: r.name,
    paid,
    assigned,
    active30d: active,
    idle,
    unassigned,
    waiting,
    unassignedValue: Math.round(unassigned * perSeat),
    bestNextStep: bestNextStep({ waiting, unassigned, idle }),
  };
};

async function loadPoolRows(db: TenantDb, onlyAppId?: string): Promise<PoolRow[]> {
  const cutoff30 = new Date(Date.now() - 30 * DAY);
  const [apps, seats, requests] = await Promise.all([
    db.find(App, { status: { $ne: 'RETIRED' }, ...(onlyAppId ? { _id: onlyAppId } : {}) } as never).select('_id name seatsPurchased annualCost').lean(),
    db.find(AppSeat, onlyAppId ? { appId: onlyAppId } : {}).select('appId lastActiveAt').lean(),
    db.find(SeatRequest, { status: 'OPEN', ...(onlyAppId ? { appId: onlyAppId } : {}) } as never).select('appId').lean(),
  ]);

  const assignedMap = new Map<string, number>();
  const activeMap = new Map<string, number>();
  for (const s of seats) {
    assignedMap.set(s.appId, (assignedMap.get(s.appId) ?? 0) + 1);
    if (s.lastActiveAt && new Date(s.lastActiveAt) >= cutoff30) {
      activeMap.set(s.appId, (activeMap.get(s.appId) ?? 0) + 1);
    }
  }
  const waitingMap = new Map<string, number>();
  for (const r of requests) {
    waitingMap.set(r.appId, (waitingMap.get(r.appId) ?? 0) + 1);
  }

  return apps
    .map((a) => ({
      id: a._id,
      name: a.name,
      paid: a.seatsPurchased,
      assigned: assignedMap.get(a._id) ?? 0,
      active: activeMap.get(a._id) ?? 0,
      waiting: waitingMap.get(a._id) ?? 0,
      annual_cost: Number(a.annualCost),
    }))
    .sort((a, b) => b.paid - a.paid || a.name.localeCompare(b.name));
}

export async function licencePool(db: TenantDb, q: PoolQuery) {
  const rows = await loadPoolRows(db);
  const all = rows.map(toItem);

  const sum = (pick: (i: (typeof all)[number]) => number) => all.reduce((n, i) => n + pick(i), 0);
  const paid = sum((i) => i.paid);
  const assigned = sum((i) => i.assigned);
  const used = sum((i) => i.active30d);
  const unassigned = sum((i) => i.unassigned);
  const unassignedValue = sum((i) => i.unassignedValue);

  const items =
    q.filter === 'unassigned'
      ? all.filter((i) => i.unassigned > 0)
      : q.filter === 'idle'
        ? all.filter((i) => i.idle > 0 && i.idle >= i.paid * MANY_IDLE_SHARE)
        : all;

  return {
    kpis: {
      apps: all.length,
      paid,
      assigned,
      assignedPercent: paid > 0 ? Math.round((assigned / paid) * 100) : 0,
      used,
      usedPercent: paid > 0 ? Math.round((used / paid) * 100) : 0,
      unassigned,
      unassignedValue,
      unassignedValueFormatted: formatInr(unassignedValue),
    },
    items,
  };
}

async function poolFor(db: TenantDb, appId: string) {
  const rows = await loadPoolRows(db, appId);
  if (!rows[0]) throw notFound('Subscription not found');
  return toItem(rows[0]);
}

export async function reassignSeats(db: TenantDb, appId: string, count: number) {
  const app = await db.findById(App, appId);
  if (!app || app.status === 'RETIRED') throw notFound('Subscription not found');

  const waiting = await db.find(SeatRequest, { appId, status: 'OPEN' }).sort({ createdAt: 1, _id: 1 });
  if (waiting.length === 0) throw unprocessable('Nobody is waiting for a seat of this app', 'NO_ONE_WAITING');

  const seats = await db.find(AppSeat, { appId });
  const heldBy = new Set(seats.map((s) => s.employeeId));
  const since = Date.now() - 30 * DAY;
  const idle = seats
    .filter((s) => !s.lastActiveAt || s.lastActiveAt.getTime() < since)
    .sort((a, b) => (a.lastActiveAt?.getTime() ?? 0) - (b.lastActiveAt?.getTime() ?? 0));
  const unassigned = Math.max(app.seatsPurchased - seats.length, 0);

  const limit = Math.min(waiting.length, unassigned + idle.length);
  if (limit === 0) throw unprocessable('There are no free or unused seats to give', 'NO_SEATS_FREE');
  if (count > limit) {
    throw unprocessable(`Only ${limit} ${limit === 1 ? 'seat' : 'seats'} can be given right now`, 'TOO_MANY_SEATS');
  }

  const chosen = waiting.slice(0, count);
  const needSeat = chosen.filter((r) => !heldBy.has(r.employeeId));
  const fromUnassigned = Math.min(unassigned, needSeat.length);
  const toReclaim = idle.slice(0, needSeat.length - fromUnassigned);

  if (toReclaim.length) await db.deleteMany(AppSeat, { _id: { $in: toReclaim.map((s) => s.id) } });
  const now = new Date();
  if (needSeat.length) {
    await db.insertMany(
      AppSeat,
      needSeat.map((r) => ({ appId, employeeId: r.employeeId, assignedAt: now, lastActiveAt: null })),
    );
  }
  await db.updateMany(SeatRequest, { _id: { $in: chosen.map((r) => r.id) } }, { $set: { status: 'MET', metAt: now } });

  const held = seats.length - toReclaim.length + needSeat.length;
  app.seatsUsed = Math.min(held, app.seatsPurchased);
  await app.save();

  return {
    app,
    given: chosen.length,
    fromUnassigned,
    reclaimed: toReclaim.length,
    stillWaiting: waiting.length - chosen.length,
    pool: await poolFor(db, appId),
  };
}

export async function createReduceIdea(db: TenantDb, input: CreateRecommendationInput) {
  const app = await db.findById(App, input.appId);
  if (!app || app.status === 'RETIRED') throw notFound('Subscription not found');
  const pool = await poolFor(db, app.id);
  const reducible = pool.unassigned + pool.idle;
  if (input.count > reducible) {
    throw unprocessable(
      `${app.name} has only ${reducible} ${reducible === 1 ? 'seat' : 'seats'} that can be given up`,
      'TOO_MANY_SEATS',
    );
  }
  const title = `Reduce ${app.name} by ${input.count} ${input.count === 1 ? 'seat' : 'seats'}`;
  const dupe = await db.findOne(Saving, { appId: app.id, title, status: 'OPEN' }).lean();
  if (dupe) throw conflict('This idea is already on the Savings ideas list');
  const perSeat = app.seatsPurchased > 0 ? app.annualCost / app.seatsPurchased : 0;
  const saving = await db.create(Saving, {
    appId: app.id,
    type: 'UNUSED_SEATS',
    title,
    amount: Math.round(input.count * perSeat),
  });
  return { app, saving: serializeSaving(await getSaving(db, saving.id)) };
}
