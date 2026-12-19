import { conflict, forbidden, notFound, unprocessable, validation } from '../lib/errors';
import { formatInr } from '../lib/money';
import type { TenantDb } from '../lib/tenant';
import { App, AppSeat, Approval, ApprovalEvent, AuditLog, Contract, Department, Employee, Recommendation, SpendRecord, Subscription, UsageEvent, User } from '../models';
import { refOf } from './approvals.service';
import type { SeatsQuery, UpdateSubscriptionInput, SeatStatus } from '../validators/subscriptionDetail';
import { checkReferences, getSubscription, yearly, type Who } from './subscriptions.service';

export const IDLE_DAYS = 30;
const DAY = 24 * 3600 * 1000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

async function recentActivity(db: TenantDb, subscriptionId: string, appId: string, limit = 10) {
  const recs = await db.find(Recommendation, { appId }).select('_id').lean();
  const recIds = recs.map((r) => r._id);
  const approvals = recIds.length
    ? await db.find(Approval, { recommendationId: { $in: recIds } }).select('_id').lean()
    : [];
  const entityIds = [subscriptionId, appId, ...recIds, ...approvals.map((a) => a._id)];

  const rows = await AuditLog.find({
    merchantId: db.merchantId,
    $or: [{ entityId: { $in: entityIds } }, { 'meta.ids': subscriptionId }],
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean();

  const actorIds = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))];
  const users = actorIds.length
    ? await User.find({ _id: { $in: actorIds } }).select('_id name').lean()
    : [];
  const userMap = new Map(users.map((u) => [u._id, u.name]));

  return rows.map((r) => ({
    id: r._id,
    at: new Date(r.createdAt).toISOString(),
    action: r.action,
    summary: r.summary,
    by: r.actorId ? { id: r.actorId, name: userMap.get(r.actorId) ?? null } : null,
  }));
}

export async function getDetail(db: TenantDb, id: string, now = new Date()) {
  const subscription = await getSubscription(db, id, now);
  const used = subscription.seatsUsed30d;

  const [contract, spendAgg, ideas] = await Promise.all([
    db.findOne(Contract, { appId: subscription.appId }).sort({ endDate: -1 }),
    SpendRecord.aggregate<{ total: number; invoices: number; since: string | null }>([
      { $match: { merchantId: db.merchantId, appId: subscription.appId } },
      { $group: { _id: null, total: { $sum: '$amount' }, invoices: { $sum: 1 }, since: { $min: '$periodStart' } } },
    ]),
    db.find(Recommendation, { appId: subscription.appId, status: { $in: ['OPEN', 'IN_APPROVAL'] } }).sort({ yearlySaving: -1 }),
  ]);

  const spend = spendAgg[0];
  const today = isoDay(now);
  const top = ideas.find((r) => r.status === 'IN_APPROVAL') ?? ideas[0];
  const ideasAmount = ideas.reduce((n, r) => n + r.yearlySaving, 0);

  return {
    subscription,
    spend: {
      total: spend?.total ?? 0,
      totalFormatted: formatInr(spend?.total ?? 0),
      invoices: spend?.invoices ?? 0,
      since: spend?.since ?? null,
    },
    ideas: {
      count: ideas.length,
      amount: ideasAmount,
      amountFormatted: formatInr(ideasAmount),
      top: top ? { id: top.id, title: top.title, evidence: top.evidence, status: top.status, yearlySaving: top.yearlySaving } : null,
    },
    kpis: {
      yearlyCost: subscription.yearlyCost,
      yearlyCostFormatted: subscription.yearlyCostFormatted,
      seatsPaid: subscription.seatsPaid,
      seatsUsed30d: used,
      costPerActiveUser: used > 0 ? Math.round((subscription.yearlyCost / used) * 100) / 100 : null,
      costPerActiveUserFormatted: used > 0 ? formatInr(subscription.yearlyCost / used) : null,
    },
    contract: contract
      ? {
          id: contract.id,
          reference: contract.reference,
          vendor: subscription.vendor?.name ?? null,
          startDate: contract.startDate,
          endDate: contract.endDate,
          value: contract.value,
          valueFormatted: formatInr(contract.value),
          autoRenew: contract.autoRenew,
          daysToEnd: Math.round((Date.parse(contract.endDate) - Date.parse(today)) / DAY),
        }
      : null,
    activity: await recentActivity(db, subscription.id, subscription.appId),
  };
}

export async function usage(db: TenantDb, id: string, months: number, now = new Date()) {
  const subscription = await getSubscription(db, id, now);
  const list: string[] = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    list.push(d.toISOString().slice(0, 7));
  }
  const fromDay = `${list[0]}-01`;
  const rows = await UsageEvent.aggregate<{ _id: string; users: number }>([
    { $match: { merchantId: db.merchantId, appId: subscription.appId, day: { $gte: fromDay } } },
    { $group: { _id: { month: { $substrBytes: ['$day', 0, 7] }, emp: '$employeeId' } } },
    { $group: { _id: '$_id.month', users: { $sum: 1 } } },
  ]);
  const byMonth = new Map(rows.map((r) => [r._id, r.users]));
  return {
    items: list.map((month) => ({ month, activeUsers: byMonth.get(month) ?? 0 })),
    seatsPaid: subscription.seatsPaid,
  };
}

// ---------------------------------------------------------------- seats

interface SeatRow {
  seat_id: string;
  person_id: string;
  name: string;
  team: string | null;
  last_active_at: Date | null;
  left_at: string | null;
  status: SeatStatus;
}

const encode = (name: string, id: string) => Buffer.from(JSON.stringify([name, id])).toString('base64url');
function decode(cursor: string): { name: string; id: string } {
  try {
    const [name, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof name !== 'string' || typeof id !== 'string' || !isUuid(id)) throw new Error();
    return { name, id };
  } catch {
    throw validation({ cursor: 'Invalid cursor' });
  }
}

async function buildSeatRows(db: TenantDb, appId: string, now: Date): Promise<{ rows: SeatRow[]; seatedIds: Set<string>; depts: Map<string, string> }> {
  const cutoff = new Date(now.getTime() - IDLE_DAYS * DAY);
  const [appSeats, employees, depts] = await Promise.all([
    db.find(AppSeat, { appId }).lean(),
    db.find(Employee).select('_id name status departmentId leftAt leftOn').lean(),
    db.find(Department).select('_id name').lean(),
  ]);
  const empById = new Map(employees.map((e) => [e._id, e]));
  const deptById = new Map(depts.map((d) => [d._id, d.name]));
  const seatedIds = new Set(appSeats.map((s) => s.employeeId));

  const rows: SeatRow[] = appSeats
    .map((se) => {
      const e = empById.get(se.employeeId);
      if (!e) return null;
      const lastActive = se.lastActiveAt ? new Date(se.lastActiveAt) : null;
      const status: SeatStatus = e.status === 'INACTIVE' ? 'left' : !lastActive || lastActive < cutoff ? 'idle' : 'active';
      return {
        seat_id: se._id,
        person_id: e._id,
        name: e.name,
        team: e.departmentId ? (deptById.get(e.departmentId) ?? null) : null,
        last_active_at: lastActive,
        left_at: e.leftAt ?? e.leftOn ?? null,
        status,
      };
    })
    .filter((x): x is SeatRow => x !== null)
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.seat_id.localeCompare(b.seat_id));

  return { rows, seatedIds, depts: deptById };
}

export async function seats(db: TenantDb, id: string, q: SeatsQuery, now = new Date()) {
  const subscription = await getSubscription(db, id, now);
  const { rows: allRows, seatedIds, depts } = await buildSeatRows(db, subscription.appId, now);

  const counts = { active: 0, idle: 0, left: 0 };
  for (const r of allRows) counts[r.status] += 1;

  let filtered = q.status ? allRows.filter((r) => r.status === q.status) : allRows;
  if (q.cursor) {
    const c = decode(q.cursor);
    filtered = filtered.filter((r) => {
      const ln = r.name.toLowerCase();
      return ln > c.name || (ln === c.name && r.seat_id > c.id);
    });
  }
  const shown = filtered.slice(0, q.limit);
  const more = filtered.length > q.limit;
  const last = shown[shown.length - 1];

  const candidates = q.cursor
    ? []
    : (await db.find(Employee, { status: 'ACTIVE' }).select('_id name departmentId').lean())
        .filter((e) => !seatedIds.has(e._id))
        .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a._id.localeCompare(b._id))
        .slice(0, 50)
        .map((e) => ({ id: e._id, name: e.name, team: e.departmentId ? (depts.get(e.departmentId) ?? null) : null }));

  return {
    candidates,
    items: shown.map((r) => ({
      seatId: r.seat_id,
      personId: r.person_id,
      name: r.name,
      team: r.team,
      lastUsedAt: r.last_active_at ? r.last_active_at.toISOString() : null,
      status: r.status,
      leftAt: r.status === 'left' ? r.left_at : null,
    })),
    nextCursor: more && last ? encode(last.name.toLowerCase(), last.seat_id) : null,
    counts,
  };
}

// ---------------------------------------------------------------- changing it

export interface Change {
  field: 'ownerUserId' | 'plan' | 'seatsPaid' | 'renewalDate' | 'departmentId' | 'status';
  label: string;
  from: unknown;
  to: unknown;
  fromText: string;
  toText: string;
}

const LABEL = {
  ownerUserId: 'owner',
  plan: 'plan',
  seatsPaid: 'seats paid',
  renewalDate: 'renewal date',
  departmentId: 'department',
  status: 'status',
} as const;

const APP_OWNER_FIELDS = new Set(['renewalDate']);

export async function updateSubscription(db: TenantDb, who: Who, id: string, input: UpdateSubscriptionInput, now = new Date()) {
  const sub = await db.findById(Subscription, id);
  if (!sub) throw notFound('Subscription not found');
  if (sub.status === 'CANCELLED') throw unprocessable('A cancelled subscription cannot be changed', 'SUBSCRIPTION_CANCELLED');

  const asked = (Object.keys(input) as (keyof UpdateSubscriptionInput)[]).filter((k) => input[k] !== undefined);
  if (who.role === 'APP_OWNER') {
    if (sub.ownerUserId !== who.id) throw forbidden('You can only change apps you own');
    const blocked = asked.filter((k) => !APP_OWNER_FIELDS.has(k));
    if (blocked.length) throw forbidden(`App owners can only change the renewal date, not: ${blocked.map((k) => LABEL[k]).join(', ')}`);
  }
  if (input.ownerUserId !== undefined || input.departmentId) await checkReferences(db, input.ownerUserId, input.departmentId);
  if (input.status !== undefined && sub.status === 'NOT_APPROVED') {
    throw unprocessable('Approve this app from Applications before changing its status', 'SUBSCRIPTION_NOT_APPROVED');
  }

  const names = new Map<string, string>();
  const ownerIds = [sub.ownerUserId, input.ownerUserId].filter((x): x is string => !!x);
  if (ownerIds.length) {
    for (const u of await User.find({ _id: { $in: ownerIds } }).select('_id name').lean()) names.set(u._id, u.name);
  }
  const deptIds = [sub.departmentId, input.departmentId].filter((x): x is string => !!x);
  const depts = new Map<string, string>();
  if (deptIds.length) {
    for (const d of await db.find(Department, { _id: { $in: deptIds } }).select('_id name').lean()) depts.set(d._id, d.name);
  }
  const text = (field: Change['field'], v: unknown) =>
    v === null || v === undefined
      ? 'none'
      : field === 'ownerUserId'
        ? (names.get(String(v)) ?? String(v))
        : field === 'departmentId'
          ? (depts.get(String(v)) ?? String(v))
          : field === 'status'
            ? String(v).toLowerCase()
            : String(v);

  const changes: Change[] = [];
  for (const field of asked) {
    const to = input[field] as string | number | null;
    const from = sub[field] as string | number | null;
    if (from === to) continue;
    changes.push({ field, label: LABEL[field], from, to, fromText: text(field, from), toText: text(field, to) });
  }
  if (changes.length === 0) return { subscription: await getSubscription(db, id, now), changes, previousOwnerId: sub.ownerUserId };

  const patch: Record<string, unknown> = {};
  const appPatch: Record<string, unknown> = {};
  for (const c of changes) {
    if (c.field === 'ownerUserId') { patch.ownerUserId = c.to as string | null; appPatch.ownerUserId = c.to as string | null; }
    if (c.field === 'plan') patch.plan = c.to as string;
    if (c.field === 'departmentId') patch.departmentId = c.to as string | null;
    if (c.field === 'status') {
      patch.status = c.to as 'ACTIVE' | 'CANCELLING' | 'CANCELLED';
      if (c.to === 'CANCELLED') appPatch.status = 'RETIRED';
    }
    if (c.field === 'renewalDate') { patch.renewalDate = c.to as string | null; appPatch.renewalDate = c.to as string | null; }
    if (c.field === 'seatsPaid') {
      patch.seatsPaid = c.to as number;
      patch.yearlyCost = yearly(c.to as number, sub.pricePerSeat, sub.billingCycle);
      appPatch.seatsPurchased = c.to as number;
      appPatch.annualCost = patch.yearlyCost;
    }
  }
  const previousOwnerId = sub.ownerUserId;
  await db.updateOne(Subscription, { _id: sub.id }, { $set: patch });
  if (Object.keys(appPatch).length) await db.updateOne(App, { _id: sub.appId }, { $set: appPatch });
  if (patch.ownerUserId !== undefined) {
    await db.updateMany(Recommendation, { appId: sub.appId, status: 'OPEN' }, { $set: { ownerUserId: patch.ownerUserId } });
  }
  return { subscription: await getSubscription(db, id, now), changes, previousOwnerId };
}

export async function reassignSeat(db: TenantDb, who: Who, id: string, seatId: string, personId: string, now = new Date()) {
  const sub = await getSubscription(db, id, now);
  if (who.role === 'APP_OWNER' && sub.owner?.id !== who.id) throw forbidden('You can only change apps you own');
  const seat = await db.findOne(AppSeat, { _id: seatId, appId: sub.appId });
  if (!seat) throw notFound('Seat not found');
  const person = await db.findById(Employee, personId);
  if (!person || person.status !== 'ACTIVE') throw validation({ personId: 'Choose someone who works here' });
  if (await db.findOne(AppSeat, { appId: sub.appId, employeeId: personId }).lean()) {
    throw conflict(`${person.name} already has a seat`);
  }
  const from = await db.findById(Employee, seat.employeeId);
  seat.employeeId = personId;
  seat.assignedAt = now;
  seat.lastActiveAt = null;
  await seat.save();

  const { rows } = await buildSeatRows(db, sub.appId, now);
  const r = rows.find((x) => x.seat_id === seatId)!;
  return {
    seat: {
      seatId: r.seat_id,
      personId: r.person_id,
      name: r.name,
      team: r.team,
      lastUsedAt: null,
      status: r.status,
      leftAt: r.status === 'left' ? r.left_at : null,
    },
    app: sub.name,
    from: from ? { id: from.id, name: from.name } : null,
    to: { id: person.id, name: person.name },
  };
}

export async function withdrawSuggestion(db: TenantDb, who: Who, id: string, now = new Date()) {
  const sub = await getSubscription(db, id, now);
  if (who.role === 'APP_OWNER' && sub.owner?.id !== who.id) throw forbidden('You can only change apps you own');
  const rec = await db.findOne(Recommendation, { appId: sub.appId, status: 'IN_APPROVAL' });
  const approval = rec ? await db.findOne(Approval, { recommendationId: rec.id, status: 'IN_APPROVAL' }) : null;
  if (!rec || !approval) throw unprocessable('Nothing is waiting for approval on this app', 'NOTHING_TO_WITHDRAW');
  const events = await db.find(ApprovalEvent, { approvalId: approval.id }).lean();
  if (events.some((e) => e.actorUserId !== null)) {
    throw unprocessable('Someone has already decided, so it cannot be withdrawn', 'ALREADY_DECIDED');
  }
  const ref = refOf(approval);
  await db.deleteMany(ApprovalEvent, { approvalId: approval.id });
  await db.deleteOne(Approval, { _id: approval.id });
  rec.status = 'OPEN';
  await rec.save();
  return { approval: 'NONE' as const, approvalId: approval.id, ref, recommendationId: rec.id, title: rec.title, app: sub.name };
}
