import { forbidden, notFound, conflict, validation } from '../lib/errors';
import { formatInr } from '../lib/money';
import type { TenantDb } from '../lib/tenant';
import { App, AppSeat, Department, Employee, Membership, Recommendation, Subscription, User, Vendor } from '../models';
import { normaliseVendorName } from '../models/Vendor';
import { addDays, attachFile, createContract, todayIst } from './contracts.service';
import type { Role } from '../models/Membership';
import type {
  BulkSubscriptionsInput,
  CreateSubscriptionInput,
  ListSubscriptionsQuery,
  SubscriptionFilters,
} from '../validators/subscriptions';

export const LOW_USE_SHARE = 0.6;
const RENEW_WINDOW_DAYS = 60;
const DECIDE_WINDOW_DAYS = 45;
const DAY = 24 * 3600 * 1000;
const FAR = '9999-12-31';

export interface Who { id: string; role: Role }

const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

interface Row {
  id: string;
  app_id: string;
  plan: string;
  seats_paid: number;
  price_per_seat: number;
  billing_cycle: 'MONTHLY' | 'YEARLY';
  yearly_cost: number;
  renewal_date: string | null;
  owner_user_id: string | null;
  department_id: string | null;
  status: 'ACTIVE' | 'CANCELLING' | 'CANCELLED' | 'NOT_APPROVED';
  source: 'MANUAL' | 'IMPORT' | 'INTEGRATION';
  created_at: Date;
  app_name: string;
  category: string | null;
  vendor_id: string | null;
  vendor_name: string | null;
  owner_name: string | null;
  department_name: string | null;
  used30: number;
  overlap: boolean;
}

const windows = (now: Date) => ({
  today: isoDay(now),
  in45: isoDay(new Date(now.getTime() + DECIDE_WINDOW_DAYS * DAY)),
  in60: isoDay(new Date(now.getTime() + RENEW_WINDOW_DAYS * DAY)),
});

const encode = (key: string | number, id: string) => Buffer.from(JSON.stringify([key, id])).toString('base64url');
function decode(cursor: string): { key: string | number; id: string } {
  try {
    const [key, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if ((typeof key !== 'string' && typeof key !== 'number') || typeof id !== 'string' || !isUuid(id)) throw new Error();
    return { key, id };
  } catch {
    throw validation({ cursor: 'Invalid cursor' });
  }
}

export async function syncFromApps(db: TenantDb) {
  const [apps, existingSubs] = await Promise.all([
    db.find(App).lean(),
    db.find(Subscription).select('appId').lean(),
  ]);
  const hasSub = new Set(existingSubs.map((s) => s.appId));
  const missing = apps.filter((a) => !hasSub.has(a._id));
  if (missing.length === 0) return;

  await db.insertMany(
    Subscription,
    missing.map((a) => ({
      appId: a._id,
      vendorId: a.vendorId ?? null,
      plan: 'Standard',
      seatsPaid: a.seatsPurchased,
      pricePerSeat: a.seatsPurchased > 0 ? Math.round((Number(a.annualCost) / a.seatsPurchased) * 100) / 100 : 0,
      billingCycle: 'YEARLY',
      yearlyCost: a.annualCost,
      renewalDate: a.renewalDate ?? null,
      ownerUserId: a.ownerUserId ?? null,
      status: a.status === 'RETIRED' ? 'CANCELLED' : 'ACTIVE',
      source: 'IMPORT',
    })),
    false,
  ).catch((err: unknown) => {
    if ((err as { code?: number })?.code !== 11000) throw err;
  });
}

async function loadAllRows(db: TenantDb, now: Date, onlyIds?: string[]): Promise<Row[]> {
  const cutoff30 = new Date(now.getTime() - 30 * DAY);
  const [subs, apps, vendors, depts, seats, employees, openConsolidates] = await Promise.all([
    db.find(Subscription, onlyIds ? { _id: { $in: onlyIds } } : {}).lean(),
    db.find(App).select('_id name category seatsUsed').lean(),
    db.find(Vendor).select('_id name').lean(),
    db.find(Department).select('_id name').lean(),
    db.find(AppSeat).select('appId employeeId lastActiveAt').lean(),
    db.find(Employee).select('_id status').lean(),
    db.find(Recommendation, { status: 'OPEN', action: 'CONSOLIDATE' }).select('appId').lean(),
  ]);

  const ownerIds = [...new Set(subs.map((s) => s.ownerUserId).filter((x): x is string => !!x))];
  const users = ownerIds.length
    ? await User.find({ _id: { $in: ownerIds } }).select('_id name').lean()
    : [];

  const appById = new Map(apps.map((a) => [a._id, a]));
  const vendorById = new Map(vendors.map((v) => [v._id, v]));
  const userById = new Map(users.map((u) => [u._id, u]));
  const deptById = new Map(depts.map((d) => [d._id, d]));
  const activeEmps = new Set(employees.filter((e) => e.status === 'ACTIVE').map((e) => e._id));
  const overlapApps = new Set(openConsolidates.map((r) => r.appId).filter((x): x is string => !!x));

  const seatsCountByApp = new Map<string, number>();
  const activeSeatsByApp = new Map<string, number>();
  for (const s of seats) {
    seatsCountByApp.set(s.appId, (seatsCountByApp.get(s.appId) ?? 0) + 1);
    if (activeEmps.has(s.employeeId) && s.lastActiveAt && new Date(s.lastActiveAt) >= cutoff30) {
      activeSeatsByApp.set(s.appId, (activeSeatsByApp.get(s.appId) ?? 0) + 1);
    }
  }

  return subs
    .map((sub) => {
      const app = appById.get(sub.appId);
      if (!app) return null;
      const hasSeats = (seatsCountByApp.get(app._id) ?? 0) > 0;
      const used30 = hasSeats ? (activeSeatsByApp.get(app._id) ?? 0) : app.seatsUsed;
      const vendor = sub.vendorId ? vendorById.get(sub.vendorId) : undefined;
      const owner = sub.ownerUserId ? userById.get(sub.ownerUserId) : undefined;
      const dept = sub.departmentId ? deptById.get(sub.departmentId) : undefined;
      return {
        id: sub._id,
        app_id: sub.appId,
        plan: sub.plan,
        seats_paid: sub.seatsPaid,
        price_per_seat: Number(sub.pricePerSeat),
        billing_cycle: sub.billingCycle,
        yearly_cost: Number(sub.yearlyCost),
        renewal_date: sub.renewalDate ?? null,
        owner_user_id: sub.ownerUserId ?? null,
        department_id: sub.departmentId ?? null,
        status: sub.status,
        source: sub.source,
        created_at: new Date(sub.createdAt),
        app_name: app.name,
        category: app.category,
        vendor_id: vendor ? vendor._id : null,
        vendor_name: vendor ? vendor.name : null,
        owner_name: owner ? owner.name : null,
        department_name: dept ? dept.name : null,
        used30,
        overlap: overlapApps.has(sub.appId),
      };
    })
    .filter((x): x is Row => x !== null);
}

type Attention = { kind: 'good' | 'low' | 'overlap' | 'decide'; note: string };

function attentionOf(r: Row, overlap: boolean, now: Date): Attention {
  if (r.status === 'CANCELLED') return { kind: 'good', note: 'Cancelled.' };
  if (overlap) return { kind: 'overlap', note: 'Users also have a similar tool.' };
  if (r.status === 'NOT_APPROVED') return { kind: 'decide', note: 'Not approved yet. Decide whether to keep it.' };
  const days = r.renewal_date ? Math.round((Date.parse(r.renewal_date) - Date.parse(isoDay(now))) / DAY) : null;
  if (days !== null && days >= 0 && days <= DECIDE_WINDOW_DAYS) {
    return { kind: 'decide', note: `Renews in ${days} ${days === 1 ? 'day' : 'days'}. Decide before then.` };
  }
  if (r.seats_paid > 0 && r.used30 / r.seats_paid < LOW_USE_SHARE) {
    return { kind: 'low', note: `Only ${Math.round((r.used30 / r.seats_paid) * 100)}% of seats are used.` };
  }
  return { kind: 'good', note: 'Looks fine.' };
}

const serialize = (r: Row, overlap: boolean, now: Date) => ({
  id: r.id,
  appId: r.app_id,
  name: r.app_name,
  category: r.category,
  vendor: r.vendor_id ? { id: r.vendor_id, name: r.vendor_name } : null,
  plan: r.plan,
  seatsPaid: r.seats_paid,
  seatsUsed30d: r.used30,
  usePct: r.seats_paid > 0 ? Math.round((r.used30 / r.seats_paid) * 1000) / 10 : 0,
  pricePerSeat: r.price_per_seat,
  pricePerSeatFormatted: formatInr(r.price_per_seat),
  billingCycle: r.billing_cycle,
  yearlyCost: r.yearly_cost,
  yearlyCostFormatted: formatInr(r.yearly_cost),
  renewalDate: r.renewal_date,
  owner: r.owner_user_id ? { id: r.owner_user_id, name: r.owner_name } : null,
  department: r.department_id ? { id: r.department_id, name: r.department_name } : null,
  status: r.status,
  source: r.source,
  attention: attentionOf(r, overlap, now),
  createdAt: new Date(r.created_at).toISOString(),
});

function matchesScope(r: Row, f: Pick<SubscriptionFilters, 'search' | 'dept' | 'owner'>): boolean {
  if (f.search) {
    const q = f.search.toLowerCase();
    const hit =
      r.app_name.toLowerCase().includes(q) ||
      (r.vendor_name ?? '').toLowerCase().includes(q) ||
      (r.owner_name ?? '').toLowerCase().includes(q);
    if (!hit) return false;
  }
  if (f.dept) {
    if (isUuid(f.dept)) {
      if (r.department_id !== f.dept) return false;
    } else if ((r.department_name ?? '').toLowerCase() !== f.dept.toLowerCase()) {
      return false;
    }
  }
  if (f.owner && r.owner_user_id !== f.owner) return false;
  return true;
}

function isLowUse(r: Row) {
  return r.status === 'ACTIVE' && r.seats_paid > 0 && r.used30 / r.seats_paid < LOW_USE_SHARE;
}
function isRenew60(r: Row, w: { today: string; in60: string }) {
  return r.status === 'ACTIVE' && r.renewal_date !== null && r.renewal_date >= w.today && r.renewal_date <= w.in60;
}
function isNeedsLook(r: Row, w: { today: string; in45: string }) {
  if (r.status === 'CANCELLED') return false;
  return (
    r.overlap ||
    r.status === 'NOT_APPROVED' ||
    (r.renewal_date !== null && r.renewal_date >= w.today && r.renewal_date <= w.in45) ||
    (r.seats_paid > 0 && r.used30 / r.seats_paid < LOW_USE_SHARE)
  );
}

function filterAndSortRows(all: Row[], f: SubscriptionFilters, now: Date) {
  const w = windows(now);
  const sort = f.sort ?? 'cost';
  const dir = f.dir ?? (sort === 'cost' ? 'desc' : 'asc');

  const filtered = all.filter((r) => {
    if (!matchesScope(r, f)) return false;
    if (f.status ? r.status !== f.status : r.status === 'CANCELLED') return false;
    if (f.filter === 'renew60' && !isRenew60(r, w)) return false;
    if (f.filter === 'lowUse' && !isLowUse(r)) return false;
    if (f.filter === 'notApproved' && r.status !== 'NOT_APPROVED') return false;
    if (f.filter === 'needsLook' && !isNeedsLook(r, w)) return false;
    if (f.filter === 'overlap' && (r.status === 'CANCELLED' || !r.overlap)) return false;
    return true;
  });

  const keyOf = (r: Row) => (sort === 'cost' ? r.yearly_cost : sort === 'renewal' ? (r.renewal_date ?? FAR) : r.app_name.toLowerCase());
  const mult = dir === 'asc' ? 1 : -1;
  filtered.sort((a, b) => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    if (ka < kb) return -1 * mult;
    if (ka > kb) return 1 * mult;
    return a.id.localeCompare(b.id) * mult;
  });
  return { filtered, keyOf, dir };
}

function paginateRows(filtered: Row[], keyOf: (r: Row) => string | number, dir: 'asc' | 'desc', limit: number, cursor?: string) {
  const after = cursor
    ? (() => {
        const c = decode(cursor);
        return filtered.filter((r) => {
          const k = keyOf(r);
          if (dir === 'asc') return k > c.key || (k === c.key && r.id > c.id);
          return k < c.key || (k === c.key && r.id < c.id);
        });
      })()
    : filtered;
  const shown = after.slice(0, limit);
  const more = after.length > limit;
  const last = shown[shown.length - 1];
  return { rows: shown, nextCursor: more && last ? encode(keyOf(last), last.id) : null };
}

export async function listSubscriptions(db: TenantDb, q: ListSubscriptionsQuery, now = new Date()) {
  await syncFromApps(db);
  const all = await loadAllRows(db, now);
  const { filtered, keyOf, dir } = filterAndSortRows(all, q, now);
  const { rows, nextCursor } = paginateRows(filtered, keyOf, dir, q.limit, q.cursor);

  const w = windows(now);
  const scoped = all.filter((r) => matchesScope(r, q));
  const totalCost = Math.round(filtered.reduce((s, r) => s + r.yearly_cost, 0) * 100) / 100;

  let live = 0;
  let renew60 = 0;
  let lowUse = 0;
  let notApproved = 0;
  let cancelled = 0;
  let needsLook = 0;
  let overlap = 0;
  for (const r of scoped) {
    if (r.status !== 'CANCELLED') live += 1;
    else cancelled += 1;
    if (isRenew60(r, w)) renew60 += 1;
    if (isLowUse(r)) lowUse += 1;
    if (r.status === 'NOT_APPROVED') notApproved += 1;
    if (isNeedsLook(r, w)) needsLook += 1;
    if (r.status !== 'CANCELLED' && r.overlap) overlap += 1;
  }

  return {
    items: rows.map((r) => serialize(r, r.overlap, now)),
    nextCursor,
    totals: { apps: filtered.length, yearlyCost: totalCost, yearlyCostFormatted: formatInr(totalCost) },
    counts: {
      all: live,
      renew60,
      lowUse,
      notApproved,
      cancelled,
      needsLook,
      renewingSoon: renew60,
      overlapping: overlap,
    },
  };
}

export async function getSubscription(db: TenantDb, id: string, now = new Date()) {
  const [found] = await loadAllRows(db, now, [id]);
  if (!found) throw notFound('Subscription not found');
  return serialize(found, found.overlap, now);
}

export async function* eachSubscription(db: TenantDb, f: SubscriptionFilters, now = new Date()) {
  await syncFromApps(db);
  const all = await loadAllRows(db, now);
  const { filtered } = filterAndSortRows(all, f, now);
  for (const r of filtered) yield serialize(r, r.overlap, now);
}

export async function options(db: TenantDb) {
  const [departments, members] = await Promise.all([
    db.find(Department).select('_id name').sort({ name: 1 }).lean(),
    Membership.find({ merchantId: db.merchantId, role: { $in: ['OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT'] } }).lean(),
  ]);
  const users = members.length
    ? await User.find({ _id: { $in: [...new Set(members.map((m) => m.userId))] } }).select('_id name').lean()
    : [];
  const owners = users
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((u) => ({ id: u._id, name: u.name }));
  return { departments: departments.map((d) => ({ id: d._id, name: d.name })), owners, billingCycles: ['MONTHLY', 'YEARLY'] as const };
}

// ---------------------------------------------------------------- CSV

const HEADER = ['App', 'Vendor', 'Plan', 'Department', 'Owner', 'Seats paid', 'Seats used (30 days)', 'Use %', 'Price per seat', 'Billing cycle', 'Yearly cost', 'Renews on', 'Status'];

const cell = (v: string | number | null) => {
  const s = v === null ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const csvHeader = () => `${HEADER.map(cell).join(',')}\r\n`;
export const csvLine = (s: ReturnType<typeof serialize>) =>
  `${[
    s.name, s.vendor?.name ?? '', s.plan, s.department?.name ?? '', s.owner?.name ?? '', s.seatsPaid, s.seatsUsed30d, s.usePct,
    s.pricePerSeat, s.billingCycle, s.yearlyCost, s.renewalDate ?? '', s.status,
  ].map(cell).join(',')}\r\n`;

// ---------------------------------------------------------------- creating

export const yearly = (seats: number, price: number, cycle: 'MONTHLY' | 'YEARLY') =>
  Math.round(seats * price * (cycle === 'MONTHLY' ? 12 : 1) * 100) / 100;

export async function checkReferences(db: TenantDb, ownerUserId?: string | null, departmentId?: string | null) {
  const fields: Record<string, string> = {};
  if (ownerUserId && !(await Membership.findOne({ userId: ownerUserId, merchantId: db.merchantId }).lean())) {
    fields.ownerUserId = 'Owner must be a member of this company';
  }
  if (departmentId && !(await db.findById(Department, departmentId).select('_id').lean())) {
    fields.departmentId = 'Department not found';
  }
  if (Object.keys(fields).length) throw validation(fields);
}

export async function vendorFor(db: TenantDb, name: string) {
  const wanted = normaliseVendorName(name);
  const all = await db.find(Vendor);
  const hit = all.find((v) => !v.mergedIntoId && (v.normalisedName ?? normaliseVendorName(v.name)) === wanted);
  return hit ?? db.create(Vendor, { name });
}

export interface ContractUpload { buffer: Buffer; originalname: string; size: number; mimetype: string }

export async function createSubscription(db: TenantDb, input: CreateSubscriptionInput, contract?: ContractUpload, userId?: string) {
  await checkReferences(db, input.ownerUserId, input.departmentId);
  const vendor = await vendorFor(db, input.vendor);
  const cost = yearly(input.seatsPaid, input.pricePerSeat, input.billingCycle);

  let app = await db.findOne(App, { name: input.name });
  if (app && (await db.findOne(Subscription, { appId: app.id }).lean())) {
    throw conflict(`A subscription for "${input.name}" already exists`);
  }
  const appFields = {
    vendorId: vendor.id,
    ownerUserId: input.ownerUserId ?? null,
    annualCost: cost,
    seatsPurchased: input.seatsPaid,
    renewalDate: input.renewalDate ?? null,
  };
  if (app) {
    Object.assign(app, appFields, { status: 'ACTIVE' });
    await app.save();
  } else {
    app = await db.create(App, { name: input.name, status: 'ACTIVE', ...appFields });
  }

  const sub = await db.create(Subscription, {
    appId: app.id,
    vendorId: vendor.id,
    plan: input.plan,
    seatsPaid: input.seatsPaid,
    pricePerSeat: input.pricePerSeat,
    billingCycle: input.billingCycle,
    yearlyCost: cost,
    renewalDate: input.renewalDate ?? null,
    ownerUserId: input.ownerUserId ?? null,
    departmentId: input.departmentId ?? null,
    status: input.status ?? 'ACTIVE',
    source: input.source ?? 'MANUAL',
  });
  const created = await getSubscription(db, sub.id);
  if (!contract) return { ...created, contract: null };

  const end = input.renewalDate ?? addDays(todayIst(), 365);
  const made = await createContract(db, {
    vendorId: vendor.id,
    appId: app.id,
    reference: `${input.name} contract`,
    startDate: addDays(end, input.billingCycle === 'MONTHLY' ? -30 : -365),
    endDate: end,
    renewalDate: input.renewalDate ?? null,
    noticeDays: 30,
    value: created.yearlyCost,
    autoRenew: false,
    extractedBy: 'MANUAL',
  });
  const stored = await attachFile(db, made.id, contract, userId ?? '');
  return { ...created, contract: { id: made.id, fileName: stored.fileName } };
}

// ---------------------------------------------------------------- bulk change

export async function bulkUpdate(db: TenantDb, who: Who, input: BulkSubscriptionsInput) {
  const ids = [...new Set(input.ids)];
  const subs = await db.find(Subscription, { _id: { $in: ids } });
  if (subs.length !== ids.length) throw notFound('One of those subscriptions was not found');
  if (who.role === 'APP_OWNER' && subs.some((s) => s.ownerUserId !== who.id)) {
    throw forbidden('You can only change apps you own');
  }
  await checkReferences(db, input.ownerUserId, input.departmentId);

  const changes: { ownerUserId?: string | null; departmentId?: string | null } = {};
  if (input.ownerUserId !== undefined) changes.ownerUserId = input.ownerUserId;
  if (input.departmentId !== undefined) changes.departmentId = input.departmentId;
  await db.updateMany(Subscription, { _id: { $in: ids } }, { $set: changes });

  const appIds = subs.map((s) => s.appId);
  if (input.ownerUserId !== undefined) {
    await db.updateMany(App, { _id: { $in: appIds } }, { $set: { ownerUserId: input.ownerUserId } });
    await db.updateMany(Recommendation, { appId: { $in: appIds }, status: 'OPEN' }, { $set: { ownerUserId: input.ownerUserId } });
  }
  const names = (await db.find(App, { _id: { $in: appIds } }).select('name').lean()).map((a) => a.name);
  return { updated: subs.length, ids, names };
}
