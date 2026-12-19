import { conflict, forbidden, notFound, unprocessable, validation } from '../lib/errors';
import { formatInr } from '../lib/money';
import { paginate } from '../lib/pagination';
import type { TenantDb } from '../lib/tenant';
import { App, Membership, User, Vendor } from '../models';
import type { Role } from '../models/Membership';
import type { CreateAppInput, ListAppsQuery, UpdateAppInput } from '../validators/apps';
import { linkSubscriptions } from './applications/link';

export type AppRow = App & {
  vendor?: { id: string; name: string } | null;
  owner?: { id: string; name: string } | null;
};

export const serializeApp = (a: AppRow) => ({
  id: a.id,
  name: a.name,
  category: a.category,
  status: a.status,
  vendor: a.vendor ? { id: a.vendor.id, name: a.vendor.name } : null,
  owner: a.owner ? { id: a.owner.id, name: a.owner.name } : null,
  annualCost: a.annualCost,
  annualCostFormatted: formatInr(a.annualCost),
  seatsPurchased: a.seatsPurchased,
  seatsUsed: a.seatsUsed,
  seatsUnused: a.seatsPurchased - a.seatsUsed,
  utilisationPct: a.seatsPurchased > 0 ? Math.round((a.seatsUsed / a.seatsPurchased) * 1000) / 10 : 0,
  renewalDate: a.renewalDate,
  createdAt: a.createdAt.toISOString(),
  updatedAt: a.updatedAt.toISOString(),
});

async function attachRelations(db: TenantDb, apps: App[]): Promise<AppRow[]> {
  if (apps.length === 0) return [];
  const vendorIds = [...new Set(apps.map((a) => a.vendorId).filter((x): x is string => !!x))];
  const ownerIds = [...new Set(apps.map((a) => a.ownerUserId).filter((x): x is string => !!x))];
  const [vendors, owners] = await Promise.all([
    vendorIds.length ? db.find(Vendor, { _id: { $in: vendorIds } }).select('_id name').lean() : Promise.resolve([]),
    ownerIds.length ? User.find({ _id: { $in: ownerIds } }).select('_id name').lean() : Promise.resolve([]),
  ]);
  const vMap = new Map(vendors.map((v) => [v._id, { id: v._id, name: v.name }]));
  const oMap = new Map(owners.map((u) => [u._id, { id: u._id, name: u.name }]));
  return apps.map((a) =>
    Object.assign(a, {
      vendor: a.vendorId ? (vMap.get(a.vendorId) ?? null) : null,
      owner: a.ownerUserId ? (oMap.get(a.ownerUserId) ?? null) : null,
    }),
  );
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function listApps(db: TenantDb, q: ListAppsQuery) {
  const where: Record<string, unknown> = { merchantId: db.merchantId };
  if (q.status) where.status = q.status;
  if (q.vendorId) where.vendorId = q.vendorId;
  if (q.q) where.name = new RegExp(escapeRegex(q.q), 'i');
  const { rows, nextCursor } = await paginate(App, { where, limit: q.limit, cursor: q.cursor });
  const hydrated = await attachRelations(db, rows);
  return { items: hydrated.map(serializeApp), nextCursor };
}

export async function getApp(db: TenantDb, id: string): Promise<AppRow> {
  const app = await db.findById(App, id);
  if (!app) throw notFound('App not found');
  const [hydrated] = await attachRelations(db, [app]);
  return hydrated;
}

async function checkReferences(db: TenantDb, vendorId?: string | null, ownerUserId?: string | null) {
  const fields: Record<string, string> = {};
  if (vendorId && !(await db.findById(Vendor, vendorId).select('_id').lean())) fields.vendorId = 'Vendor not found';
  if (ownerUserId && !(await Membership.findOne({ userId: ownerUserId, merchantId: db.merchantId }).lean())) {
    fields.ownerUserId = 'Owner must be a member of this company';
  }
  if (Object.keys(fields).length) throw validation(fields);
}

function checkSeats(purchased: number, used: number) {
  if (used > purchased) throw unprocessable('Seats used cannot exceed seats purchased', 'SEATS_EXCEEDED');
}

async function assertNameFree(db: TenantDb, name: string, exceptId?: string) {
  const clash = await db.findOne(App, { name }).select('_id').lean();
  if (clash && clash._id !== exceptId) throw conflict(`An app named "${name}" already exists`);
}

export async function createApp(db: TenantDb, input: CreateAppInput) {
  await assertNameFree(db, input.name);
  await checkReferences(db, input.vendorId, input.ownerUserId);
  checkSeats(input.seatsPurchased ?? 0, input.seatsUsed ?? 0);
  const app = await db.create(App, {
    name: input.name,
    category: input.category ?? null,
    vendorId: input.vendorId ?? null,
    ownerUserId: input.ownerUserId ?? null,
    status: input.status ?? 'ACTIVE',
    annualCost: input.annualCost ?? 0,
    seatsPurchased: input.seatsPurchased ?? 0,
    seatsUsed: input.seatsUsed ?? 0,
    renewalDate: input.renewalDate ?? null,
  });
  await linkSubscriptions(db);
  return getApp(db, app.id);
}

const APP_OWNER_FIELDS = new Set(['category', 'seatsUsed', 'renewalDate']);

export async function updateApp(
  db: TenantDb,
  id: string,
  input: UpdateAppInput,
  actor: { userId: string; role: Role },
) {
  const app = await getApp(db, id);

  if (actor.role === 'APP_OWNER') {
    if (app.ownerUserId !== actor.userId) throw forbidden('You can only edit apps you own');
    const blocked = Object.keys(input).filter((k) => !APP_OWNER_FIELDS.has(k));
    if (blocked.length) throw forbidden(`App owners cannot change: ${blocked.join(', ')}`);
  }

  if (input.name !== undefined && input.name !== app.name) await assertNameFree(db, input.name, id);
  if (input.vendorId !== undefined || input.ownerUserId !== undefined) {
    await checkReferences(db, input.vendorId, input.ownerUserId);
  }
  checkSeats(input.seatsPurchased ?? app.seatsPurchased, input.seatsUsed ?? app.seatsUsed);

  Object.assign(app, input);
  await app.save();
  return getApp(db, id);
}

export async function deleteApp(db: TenantDb, id: string) {
  const app = await getApp(db, id);
  if (app.status !== 'RETIRED') throw unprocessable('Retire the app before deleting it', 'APP_NOT_RETIRED');
  await db.deleteOne(App, { _id: id });
  return app;
}
