import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import { forbidden, notFound } from '../lib/errors';
import { APP_CATALOGUE } from '../lib/appCatalogue';
import { App, Department, Employee, Membership, User, Vendor } from '../models';
import type { Role } from '../models/Membership';
import { peopleIndex } from '../services/importPipeline.service';
import { runEngine } from '../services/recommendationEngine';
import * as service from '../services/manualEntry.service';

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type Kind = service.ManualKind;
const kindOf = (req: Request) => req.valid.params.kind as Kind;

/** Role check per kind, after the tenant is known. */
export const kindRole = (req: Request, _res: Response, next: (e?: unknown) => void) => {
  const kind = req.params.kind as Kind;
  if (!service.MANUAL_KINDS.includes(kind)) return next(notFound('Unknown kind of record'));
  if (!service.KIND_ROLES[kind].includes(req.role)) return next(forbidden('You cannot add this kind of record'));
  next();
};

export const check = async (req: Request, res: Response) => {
  const kind = kindOf(req);
  res.json(await service.checkManual(req.db, kind, service.toFields(kind, req.valid.body.fields)));
};

export const save = async (req: Request, res: Response) => {
  const kind = kindOf(req);
  const fields = service.toFields(kind, req.valid.body.fields);
  const action = req.valid.body.duplicateAction as service.DuplicateAction | undefined;
  const file = req.file ? { name: req.file.originalname.slice(0, 200), mime: req.file.mimetype, data: req.file.buffer } : null;
  const out = await service.saveManual(req.db, { id: req.user.id, role: req.role }, kind, fields, action, file);

  if (out.kind === 'duplicate') {
    res.status(409).json({ error: { code: 'DUPLICATE_FOUND', message: out.duplicate.summary }, duplicate: out.duplicate });
    return;
  }
  const { saved } = out;
  const merged = saved.action === 'merged';
  await audit(
    req,
    merged ? 'MANUAL_MERGE' : 'MANUAL_CREATE',
    out.entity,
    saved.id,
    merged ? `Updated ${saved.name} by hand` : `Added ${saved.name} by hand`,
    { kind, source: 'MANUAL', before: saved.before, after: saved.after },
  );
  await runEngine(req.db); // the savings engine looks at the new data
  invalidateDashboardOnChange(res, req.merchantId);
  res.status(merged ? 200 : 201).json({ id: saved.id, name: saved.name, action: saved.action, kind });
};

export const catalogue = async (req: Request, res: Response) => {
  const q = (req.valid.query.q as string).toLowerCase();
  if (q.length < 2) {
    res.json({ items: [] });
    return;
  }
  const own = await App.find(req.db.scope({ name: { $regex: escapeRegex(q), $options: 'i' } })).limit(20);
  // Only the vendors of the apps found (at most 20), not every vendor of the company
  const vendorIds = [...new Set(own.map((a) => a.vendorId).filter((v): v is string => !!v))];
  const vendors = vendorIds.length ? await Vendor.find(req.db.scope({ _id: { $in: vendorIds } })).select('name') : [];
  const vendorName = new Map(vendors.map((v) => [v.id, v.name]));
  const items = new Map<string, { name: string; vendor: string; category: string }>();
  for (const a of own) items.set(a.name.toLowerCase(), { name: a.name, vendor: vendorName.get(a.vendorId ?? '') ?? '', category: a.category ?? '' });
  for (const c of APP_CATALOGUE) {
    if (c.name.toLowerCase().includes(q) && !items.has(c.name.toLowerCase())) items.set(c.name.toLowerCase(), c);
  }
  // Names that start with what was typed come first
  const ranked = [...items.values()].sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)) || a.name.localeCompare(b.name));
  res.json({ items: ranked.slice(0, 8) });
};

export const lookupPerson = async (req: Request, res: Response) => {
  const address = req.valid.query.email as string;
  // Every way a person is matched (exact email, or the same address written with dots or +tags) keeps the same domain,
  // so only the people at that domain are loaded, not the whole company.
  const domain = escapeRegex(address.split('@')[1] ?? '');
  const candidates = await Employee.find(req.db.scope({ email: { $regex: `@${domain}$`, $options: 'i' } })).select('name email departmentId');
  const emp = peopleIndex(candidates).find(address, '');
  if (!emp) throw notFound('No one has this email');
  const user = await User.findOne({ email: address.toLowerCase() });
  const member = user ? await Membership.findOne({ userId: user.id, merchantId: req.merchantId }) : null;
  const dept = emp.departmentId ? await Department.findOne(req.db.scope({ _id: emp.departmentId })).select('name') : null;
  res.json({ email: emp.email, name: emp.name, department: dept?.name ?? null, role: (member?.role as Role | undefined) ?? null });
};

export const missingPrices = async (req: Request, res: Response) => {
  res.json(await service.missingPrices(req.db));
};

export const setPrices = async (req: Request, res: Response) => {
  const changes = await service.setPrices(req.db, req.valid.body);
  for (const c of changes) {
    await audit(req, 'PRICE_SET', 'Subscription', c.id, `Set the price of ${c.app}`, { before: c.before, after: c.after });
  }
  await runEngine(req.db);
  invalidateDashboardOnChange(res, req.merchantId);
  res.json({ saved: changes.length });
};
