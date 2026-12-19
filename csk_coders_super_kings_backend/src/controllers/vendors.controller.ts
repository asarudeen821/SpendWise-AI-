import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import { notify } from '../lib/notify';
import * as briefs from '../services/vendorBrief.service';
import * as service from '../services/vendors.service';

export const list = async (req: Request, res: Response) => {
  res.json(await service.listVendors(req.db, req.valid.query));
};

export const get = async (req: Request, res: Response) => {
  res.json(await service.getVendorDetail(req.db, req.valid.params.id));
};

export const brief = async (req: Request, res: Response) => {
  res.json(await briefs.getVendorBrief(req.db, req.valid.params.id));
};

export const refreshBrief = async (req: Request, res: Response) => {
  const result = await briefs.getVendorBrief(req.db, req.valid.params.id, { refresh: true });
  await audit(req, 'vendor.brief.refresh', 'Vendor', req.valid.params.id, 'Asked for a new vendor brief', {
    source: result.source,
  });
  res.json(result);
};

export const create = async (req: Request, res: Response) => {
  const vendor = await service.createVendor(req.db, req.valid.body);
  await audit(req, 'vendor.create', 'Vendor', vendor.id, `Created vendor ${vendor.name}`, { name: vendor.name });
  invalidateDashboardOnChange(res, req.merchantId);
  res.status(201).json(service.serializeVendor(vendor));
};

export const update = async (req: Request, res: Response) => {
  const vendor = await service.updateVendor(req.db, req.valid.params.id, req.valid.body);
  // Field names only: contact details are personal data and stay out of the audit meta.
  await audit(req, 'vendor.update', 'Vendor', vendor.id, `Updated vendor ${vendor.name}`, {
    changed: Object.keys(req.valid.body),
  });
  res.json(service.serializeVendor(vendor));
};

export const remove = async (req: Request, res: Response) => {
  const vendor = await service.deleteVendor(req.db, req.valid.params.id);
  await audit(req, 'vendor.delete', 'Vendor', vendor.id, `Deleted vendor ${vendor.name}`, { name: vendor.name });
  invalidateDashboardOnChange(res, req.merchantId);
  res.status(204).end();
};

export const merge = async (req: Request, res: Response) => {
  const { source, target, moved } = await service.mergeVendors(req.db, req.valid.params.id, req.valid.body.intoVendorId);
  await audit(req, 'vendor.merge', 'Vendor', source.id, `Merged vendor ${source.name} into ${target.name}`, {
    intoVendorId: target.id,
    moved,
  });
  briefs.forgetBrief(req.merchantId, source.id);
  briefs.forgetBrief(req.merchantId, target.id);
  invalidateDashboardOnChange(res, req.merchantId); // vendor count changes
  await notify(
    await service.adminIds(req.db, req.user.id),
    'vendor.merged',
    `${source.name} was merged into ${target.name}`,
    `${req.user.email} moved ${moved.apps} app(s) and ${moved.contracts} contract(s) to ${target.name}.`,
    `/vendors?vendor=${target.id}`,
  );
  res.json({ vendor: service.serializeVendor(target), mergedVendorId: source.id, moved });
};
