import { conflict, notFound, unprocessable, validation } from '../lib/errors';
import { formatInr, moneyOut } from '../lib/money';
import type { TenantDb } from '../lib/tenant';
import { App, Contract, Membership, Saving, SpendRecord, Vendor } from '../models';
import { normaliseVendorName, type AccountManager } from '../models/Vendor';
import type { CreateVendorInput, ListVendorsQuery, UpdateVendorInput } from '../validators/vendors';

const DAY = 24 * 3600 * 1000;
export const RENEWAL_WINDOW_DAYS = 60;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const todayIso = () => isoDay(new Date());
const addDays = (iso: string, days: number) => isoDay(new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY));
const monthStart = (y: number, m: number) => isoDay(new Date(Date.UTC(y, m, 1)));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function windows(now = new Date()) {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const end = monthStart(y, m);
  const years = [0, 1, 2, 3].map((k) => ({
    from: monthStart(y, m - 12 * (k + 1)),
    to: monthStart(y, m - 12 * k),
    label: String(new Date(Date.UTC(y, m - 12 * k - 1, 1)).getUTCFullYear()),
  }));
  const qStart = m - (m % 3);
  const quarters = [1, 2, 3, 4].map((k) => {
    const first = new Date(Date.UTC(y, qStart - 3 * k, 1));
    const fm = first.getUTCMonth();
    return {
      from: isoDay(first),
      to: monthStart(y, qStart - 3 * (k - 1)),
      label: `${MONTHS[fm]}–${MONTHS[fm + 2]} ${first.getUTCFullYear()}`,
    };
  });
  return { end, years: years.reverse(), quarters: quarters.reverse() };
}

interface VendorAgg {
  vendor: Vendor;
  apps: App[];
  yearlySpend: number;
  nextRenewal: string | null;
  last12: number;
  prev12: number;
}

const change = (last: number, prev: number) => (prev > 0 ? Math.round(((last - prev) / prev) * 1000) / 1000 : null);

async function spendWindows(db: TenantDb, vendorId?: string) {
  const { end, years } = windows();
  const y1 = years[3].from;
  const y2 = years[2].from;

  const match: Record<string, unknown> = {
    merchantId: db.merchantId,
    vendorId: vendorId ?? { $ne: null },
    periodStart: { $gte: y2, $lt: end },
  };
  const rows = await SpendRecord.aggregate<{ _id: string; last12: number; prev12: number }>([
    { $match: match },
    {
      $group: {
        _id: '$vendorId',
        last12: { $sum: { $cond: [{ $gte: ['$periodStart', y1] }, '$amount', 0] } },
        prev12: { $sum: { $cond: [{ $lt: ['$periodStart', y1] }, '$amount', 0] } },
      },
    },
  ]);
  return new Map(rows.map((r) => [r._id, { last12: Number(r.last12 ?? 0), prev12: Number(r.prev12 ?? 0) }]));
}

async function aggregates(db: TenantDb): Promise<VendorAgg[]> {
  const today = todayIso();
  const [vendors, apps, contracts, spend] = await Promise.all([
    db.find(Vendor, { mergedIntoId: null }),
    db.find(App, { status: { $ne: 'RETIRED' }, vendorId: { $ne: null } }),
    db.find(Contract, { endDate: { $gte: today } }).select('vendorId endDate').lean(),
    spendWindows(db),
  ]);
  const appsBy = groupBy(apps, (a) => a.vendorId!);
  const contractsBy = groupBy(contracts, (c) => c.vendorId);
  return vendors.map((vendor) => {
    const own = (appsBy.get(vendor.id) ?? []).sort((a, b) => b.annualCost - a.annualCost);
    const dates = [
      ...own.map((a) => a.renewalDate).filter((d): d is string => !!d && d >= today),
      ...(contractsBy.get(vendor.id) ?? []).map((c) => c.endDate),
    ].sort();
    const s = spend.get(vendor.id) ?? { last12: 0, prev12: 0 };
    return {
      vendor,
      apps: own,
      yearlySpend: round2(own.reduce((sum, a) => sum + a.annualCost, 0)),
      nextRenewal: dates[0] ?? null,
      ...s,
    };
  });
}

function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(r);
  }
  return map;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const share = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 1000) / 1000 : 0);

function products(apps: App[]): string | null {
  if (apps.length === 0) return null;
  const names = apps.slice(0, 2).map((a) => a.name);
  return apps.length > 2 ? `${names.join(', ')} +${apps.length - 2} more` : names.join(', ');
}

export const serializeVendor = (v: Vendor) => ({
  id: v.id,
  name: v.name,
  category: v.category,
  contactEmail: v.contactEmail,
  website: v.website,
  accountManager: v.accountManager,
  notes: v.notes,
  annualSpend: v.annualSpend,
  annualSpendFormatted: formatInr(v.annualSpend),
  createdAt: v.createdAt.toISOString(),
  updatedAt: v.updatedAt.toISOString(),
});

function listItem(a: VendorAgg, total: number) {
  return {
    id: a.vendor.id,
    name: a.vendor.name,
    category: a.vendor.category,
    website: a.vendor.website,
    products: products(a.apps),
    appsCount: a.apps.length,
    yearlySpend: moneyOut(a.yearlySpend),
    shareOfSpend: share(a.yearlySpend, total),
    changeVsLastYear: change(a.last12, a.prev12),
    nextRenewal: a.nextRenewal,
    annualSpend: a.yearlySpend,
    annualSpendFormatted: formatInr(a.yearlySpend),
  };
}

const encodeOffset = (n: number) => Buffer.from(JSON.stringify({ o: n })).toString('base64url');
function decodeOffset(cursor: string): number {
  try {
    const { o } = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { o: unknown };
    if (typeof o === 'number' && Number.isInteger(o) && o >= 0) return o;
  } catch {
    /* fall through */
  }
  throw validation({ cursor: 'Invalid cursor' });
}

export async function listVendors(db: TenantDb, q: ListVendorsQuery) {
  const all = await aggregates(db);
  const total = all.reduce((s, a) => s + a.yearlySpend, 0);
  const today = todayIso();
  const horizon = addDays(today, RENEWAL_WINDOW_DAYS);

  const bySpend = [...all].sort((a, b) => b.yearlySpend - a.yearlySpend || a.vendor.name.localeCompare(b.vendor.name));
  const renewingApps = all.flatMap((a) => a.apps.filter((app) => app.renewalDate && app.renewalDate >= today && app.renewalDate <= horizon));
  const renewingVendors = all.filter((a) => a.nextRenewal && a.nextRenewal <= horizon);
  const summary = {
    vendors: all.length,
    subscriptions: all.reduce((s, a) => s + a.apps.length, 0),
    yearlySpend: moneyOut(round2(total)),
    changeVsLastYear: change(
      all.reduce((s, a) => s + a.last12, 0),
      all.reduce((s, a) => s + a.prev12, 0),
    ),
    top5Share: share(
      bySpend.slice(0, 5).reduce((s, a) => s + a.yearlySpend, 0),
      total,
    ),
    renewingSoon: {
      days: RENEWAL_WINDOW_DAYS,
      vendors: renewingVendors.length,
      atStake: moneyOut(round2(renewingApps.reduce((s, app) => s + app.annualCost, 0))),
    },
  };

  const needle = q.search ? q.search.toLowerCase() : '';
  const matches = needle
    ? all.filter((a) => a.vendor.name.toLowerCase().includes(needle) || a.apps.some((app) => app.name.toLowerCase().includes(needle)))
    : all;
  const sorted =
    q.sort === 'name'
      ? [...matches].sort((a, b) => a.vendor.name.localeCompare(b.vendor.name))
      : [...matches].sort((a, b) => b.yearlySpend - a.yearlySpend || a.vendor.name.localeCompare(b.vendor.name));

  const offset = q.cursor ? decodeOffset(q.cursor) : 0;
  const page = sorted.slice(offset, offset + q.limit);
  const next = offset + q.limit;
  return {
    items: page.map((a) => listItem(a, total)),
    nextCursor: next < sorted.length ? encodeOffset(next) : null,
    total: sorted.length,
    summary,
  };
}

export async function getVendor(db: TenantDb, id: string) {
  const vendor = await db.findById(Vendor, id);
  if (!vendor || vendor.mergedIntoId) throw notFound('Vendor not found');
  return vendor;
}

export async function getVendorDetail(db: TenantDb, id: string) {
  const vendor = await getVendor(db, id);
  const today = todayIso();
  const { end, years, quarters } = windows();
  const from = years[0].from < quarters[0].from ? years[0].from : quarters[0].from;

  const [apps, contracts, months, spend, companyTotalAgg] = await Promise.all([
    db.find(App, { vendorId: id }).sort({ annualCost: -1 }),
    db.find(Contract, { vendorId: id }).sort({ endDate: 1 }),
    SpendRecord.aggregate<{ _id: string; amount: number }>([
      { $match: { merchantId: db.merchantId, vendorId: id, periodStart: { $gte: from, $lt: end } } },
      { $group: { _id: '$periodStart', amount: { $sum: '$amount' } } },
    ]),
    spendWindows(db, id),
    App.aggregate<{ total: number }>([
      { $match: { merchantId: db.merchantId, status: { $ne: 'RETIRED' }, vendorId: { $ne: null } } },
      { $group: { _id: null, total: { $sum: '$annualCost' } } },
    ]),
  ]);

  const companyTotal = Number(companyTotalAgg[0]?.total ?? 0);
  const live = apps.filter((a) => a.status !== 'RETIRED');
  const yearlySpend = round2(live.reduce((s, a) => s + a.annualCost, 0));
  const bucket = (w: { from: string; to: string }) =>
    round2(months.filter((r) => r._id >= w.from && r._id < w.to).reduce((s, r) => s + Number(r.amount), 0));
  const s = spend.get(id) ?? { last12: 0, prev12: 0 };
  const futureDates = [
    ...live.map((a) => a.renewalDate).filter((d): d is string => !!d && d >= today),
    ...contracts.map((c) => c.endDate).filter((d) => d >= today),
  ].sort();

  const savings = apps.length
    ? await db.find(Saving, { appId: { $in: apps.map((a) => a.id) }, status: 'OPEN' }).sort({ amount: -1 })
    : [];
  const appName = new Map(apps.map((a) => [a.id, a.name]));

  return {
    ...serializeVendor(vendor),
    products: products(live),
    kpis: {
      yearlySpend: moneyOut(yearlySpend),
      shareOfSpend: share(yearlySpend, companyTotal),
      changeVsLastYear: change(s.last12, s.prev12),
      appsCount: live.length,
      contractsCount: contracts.filter((c) => c.endDate >= today).length,
      nextRenewal: futureDates[0] ?? null,
    },
    apps: apps.map((a) => ({
      id: a.id,
      name: a.name,
      category: a.category,
      status: a.status,
      seatsPurchased: a.seatsPurchased,
      seatsUsed: a.seatsUsed,
      annualCost: moneyOut(a.annualCost),
      renewalDate: a.renewalDate,
    })),
    contracts: contracts.map((c) => ({
      id: c.id,
      reference: c.reference ?? `Contract ending ${formatDay(c.endDate)}`,
      appId: c.appId,
      appName: c.appId ? (appName.get(c.appId) ?? null) : null,
      startDate: c.startDate,
      endDate: c.endDate,
      value: moneyOut(c.value),
      autoRenew: c.autoRenew,
    })),
    spendByYear: years.map((w) => ({ label: w.label, amount: moneyOut(bucket(w)) })),
    spendByQuarter: quarters.map((w) => ({ label: w.label, amount: moneyOut(bucket(w)) })),
    openRecommendations: savings.map((sv) => ({
      id: sv.id,
      title: sv.title,
      type: sv.type,
      appId: sv.appId,
      appName: sv.appId ? (appName.get(sv.appId) ?? null) : null,
      amount: moneyOut(sv.amount),
    })),
    openSavingsTotal: moneyOut(round2(savings.reduce((sum, sv) => sum + sv.amount, 0))),
  };
}

export type VendorDetail = Awaited<ReturnType<typeof getVendorDetail>>;

async function assertNameFree(db: TenantDb, name: string, exceptId?: string) {
  const wanted = normaliseVendorName(name);
  const all = await db.find(Vendor).select('_id name normalisedName').lean();
  const clash = all.find((v) => v._id !== exceptId && (v.normalisedName ?? normaliseVendorName(v.name)) === wanted);
  if (clash) throw conflict(`A vendor named "${clash.name}" already exists`);
}

export async function createVendor(db: TenantDb, input: CreateVendorInput) {
  await assertNameFree(db, input.name);
  return db.create(Vendor, {
    name: input.name,
    category: input.category ?? null,
    contactEmail: input.contactEmail ?? null,
    website: input.website ?? null,
  });
}

export async function updateVendor(db: TenantDb, id: string, input: UpdateVendorInput) {
  const vendor = await getVendor(db, id);
  if (input.name !== undefined && input.name !== vendor.name) await assertNameFree(db, input.name, id);
  const { accountManager: am, ...rest } = input;
  const accountManager: AccountManager | null | undefined =
    am === undefined ? undefined : am === null ? null : { name: am.name, email: am.email ?? null, phone: am.phone ?? null };
  Object.assign(vendor, rest, accountManager !== undefined ? { accountManager } : {});
  await vendor.save();
  return vendor;
}

export async function deleteVendor(db: TenantDb, id: string) {
  const vendor = await getVendor(db, id);
  const apps = await db.count(App, { vendorId: id });
  if (apps > 0) throw unprocessable(`Vendor still has ${apps} app(s); move or retire them first`, 'VENDOR_HAS_APPS');
  await db.deleteOne(Vendor, { _id: id });
  return vendor;
}

export async function mergeVendors(db: TenantDb, id: string, intoId: string) {
  if (id === intoId) throw unprocessable('Choose a different vendor to merge into', 'SAME_VENDOR');
  const source = await getVendor(db, id);
  const target = await getVendor(db, intoId).catch(() => {
    throw notFound('The vendor to merge into was not found');
  });

  const [appsRes, contractsRes, spendRes] = await Promise.all([
    db.updateMany(App, { vendorId: source.id }, { $set: { vendorId: target.id } }),
    db.updateMany(Contract, { vendorId: source.id }, { $set: { vendorId: target.id } }),
    db.updateMany(SpendRecord, { vendorId: source.id }, { $set: { vendorId: target.id } }),
  ]);
  await db.updateMany(Vendor, { mergedIntoId: source.id }, { $set: { mergedIntoId: target.id } });

  target.website = target.website ?? source.website;
  target.category = target.category ?? source.category;
  target.contactEmail = target.contactEmail ?? source.contactEmail;
  target.accountManager = target.accountManager ?? source.accountManager;
  target.notes = [target.notes, source.notes].filter(Boolean).join('\n\n') || null;
  target.annualSpend = round2(target.annualSpend + source.annualSpend);
  await target.save();

  source.mergedIntoId = target.id;
  source.annualSpend = 0;
  await source.save();

  return {
    source,
    target,
    moved: {
      apps: appsRes.modifiedCount ?? 0,
      contracts: contractsRes.modifiedCount ?? 0,
      spendRecords: spendRes.modifiedCount ?? 0,
    },
  };
}

export async function adminIds(db: TenantDb, exceptUserId: string) {
  const rows = await Membership.find({
    merchantId: db.merchantId,
    role: { $in: ['OWNER', 'ADMIN'] },
    userId: { $ne: exceptUserId },
  })
    .select('userId')
    .lean();
  return rows.map((r) => r.userId);
}
