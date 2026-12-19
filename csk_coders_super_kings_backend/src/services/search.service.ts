import type { TenantDb } from '../lib/tenant';
import { formatInr } from '../lib/money';
import { App, Contract, Department, Employee, Subscription, Vendor } from '../models';

export const SEARCH_LIMIT = 8;

export interface SearchResults {
  apps: { id: string; name: string; yearlyCost: number; yearlyCostFormatted: string }[];
  vendors: { id: string; name: string }[];
  people: { id: string; name: string; team: string | null }[];
  contracts: { id: string; title: string; vendor: string }[];
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function search(db: TenantDb, q: string): Promise<SearchResults> {
  const esc = escapeRegex(q);
  const contains = new RegExp(esc, 'i');
  const starts = new RegExp(`^${esc}`, 'i');

  const [subs, allApps, allVendors, employees, departments, allContracts] = await Promise.all([
    db.find(Subscription, { status: { $ne: 'CANCELLED' } }).select('_id appId yearlyCost').lean(),
    db.find(App).select('_id name').lean(),
    db.find(Vendor, { mergedIntoId: null }).select('_id name').lean(),
    db.find(Employee, {
      $or: [{ name: contains }, { email: contains }, { aliases: contains }],
    })
      .select('_id name departmentId status')
      .lean(),
    db.find(Department).select('_id name').lean(),
    db.find(Contract).select('_id vendorId appId reference endDate').lean(),
  ]);

  const appNameById = new Map(allApps.map((a) => [a._id, a.name]));
  const vendorNameById = new Map(allVendors.map((v) => [v._id, v.name]));
  const deptNameById = new Map(departments.map((d) => [d._id, d.name]));

  const apps = subs
    .map((s) => ({
      id: s._id,
      name: appNameById.get(s.appId) ?? '',
      yearlyCost: Number(s.yearlyCost) || 0,
    }))
    .filter((a) => a.name && contains.test(a.name))
    .sort((a, b) => {
      const sa = starts.test(a.name) ? 0 : 1;
      const sb = starts.test(b.name) ? 0 : 1;
      return sa - sb || a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || b.yearlyCost - a.yearlyCost;
    })
    .slice(0, SEARCH_LIMIT)
    .map((a) => ({
      id: a.id,
      name: a.name,
      yearlyCost: a.yearlyCost,
      yearlyCostFormatted: formatInr(a.yearlyCost),
    }));

  const vendors = allVendors
    .filter((v) => contains.test(v.name))
    .sort((a, b) => {
      const sa = starts.test(a.name) ? 0 : 1;
      const sb = starts.test(b.name) ? 0 : 1;
      return sa - sb || a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    })
    .slice(0, SEARCH_LIMIT)
    .map((v) => ({ id: v._id, name: v.name }));

  const people = employees
    .sort((a, b) => {
      const actA = a.status === 'ACTIVE' ? 0 : 1;
      const actB = b.status === 'ACTIVE' ? 0 : 1;
      const sa = starts.test(a.name) ? 0 : 1;
      const sb = starts.test(b.name) ? 0 : 1;
      return actA - actB || sa - sb || a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    })
    .slice(0, SEARCH_LIMIT)
    .map((p) => ({
      id: p._id,
      name: p.name,
      team: p.departmentId ? (deptNameById.get(p.departmentId) ?? null) : null,
    }));

  const contracts = allContracts
    .map((c) => {
      const vName = vendorNameById.get(c.vendorId);
      if (!vName) return null;
      const aName = c.appId ? (appNameById.get(c.appId) ?? null) : null;
      const title = aName ?? c.reference ?? vName;
      const matches =
        (aName && contains.test(aName)) ||
        contains.test(vName) ||
        (c.reference && contains.test(c.reference));
      if (!matches) return null;
      return { id: c._id, title, vendor: vName, endDate: c.endDate };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => {
      const sa = starts.test(a.title) ? 0 : 1;
      const sb = starts.test(b.title) ? 0 : 1;
      return sa - sb || b.endDate.localeCompare(a.endDate);
    })
    .slice(0, SEARCH_LIMIT)
    .map(({ id, title, vendor }) => ({ id, title, vendor }));

  return { apps, vendors, people, contracts };
}
