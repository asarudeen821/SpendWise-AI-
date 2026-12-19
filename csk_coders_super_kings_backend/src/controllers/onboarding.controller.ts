import type { Request, Response } from 'express';
import { runEngine } from '../services/recommendationEngine';
import { audit } from '../lib/audit';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import * as imports from '../services/imports.service';
import * as service from '../services/onboarding.service';
import { validation } from '../lib/errors';
import { sniffImage } from '../middleware/upload';
import { logoBody } from '../validators/onboarding';
import { User } from '../models';

// ---- company profile
export const getMerchant = async (req: Request, res: Response) => {
  res.json(await service.getMerchant(req.db, req.role));
};

export const updateMerchant = async (req: Request, res: Response) => {
  const out = await service.updateMerchant(req.db, req.role, req.valid.body);
  await audit(req, 'merchant.update', 'Merchant', req.merchantId, 'Updated company details', {
    changed: Object.keys(req.valid.body),
  });
  res.json(out);
};

/** A multipart "file" (the web form) or a JSON { dataUrl }. */
export const setLogo = async (req: Request, res: Response) => {
  let dataUrl: string;
  if (req.file) {
    // The type comes from the file's own bytes, never from the client's header
    const mime = sniffImage(req.file.buffer);
    if (!mime) throw validation({ file: 'Choose a PNG, JPG or WebP image under 1 MB' });
    dataUrl = `data:${mime};base64,${req.file.buffer.toString('base64')}`;
  } else {
    const parsed = logoBody.safeParse(req.body);
    if (!parsed.success) throw validation({ file: 'Choose a PNG, JPG or WebP image under 1 MB' });
    dataUrl = parsed.data.dataUrl;
    // The label in front of the data must match the bytes behind it
    const mime = sniffImage(Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
    if (!mime) throw validation({ file: 'Choose a PNG, JPG or WebP image under 1 MB' });
    dataUrl = `data:${mime};base64,${dataUrl.slice(dataUrl.indexOf(',') + 1)}`;
  }
  const out = await service.setLogo(req.db, req.role, dataUrl);
  await audit(req, 'merchant.logo', 'Merchant', req.merchantId, 'Changed the company logo');
  res.json(out);
};

export const removeLogo = async (req: Request, res: Response) => {
  await service.removeLogo(req.db, req.role);
  await audit(req, 'merchant.logo', 'Merchant', req.merchantId, 'Removed the company logo');
  res.status(204).end();
};

// ---- setup progress
export const getProgress = async (req: Request, res: Response) => {
  res.json(await service.getProgress(req.db));
};

export const saveProgress = async (req: Request, res: Response) => {
  res.json(await service.saveProgress(req.db, req.valid.body));
};

export const finishProgress = async (req: Request, res: Response) => {
  const out = await service.finishProgress(req.db);
  await audit(req, 'merchant.onboarding_complete', 'Merchant', req.merchantId, 'Finished company setup');
  res.json(out);
};

/** "Skip for now": finish setup where it is; the Overview checklist shows what is left. */
export const skipOnboarding = async (req: Request, res: Response) => {
  const { progress, alreadyFinished } = await service.skipOnboarding(req.db);
  if (!alreadyFinished) {
    await audit(req, 'merchant.onboarding_skipped', 'Merchant', req.merchantId, 'Skipped the rest of company setup', {
      step: progress.currentStep,
      stepsLeft: progress.checklist.filter((i) => !i.done).length,
    });
    invalidateDashboardOnChange(res, req.merchantId);
  }
  res.json(progress);
};

export const wizardResults = async (req: Request, res: Response) => {
  res.json(await service.wizardResults(req.db));
};

export const completeOnboarding = async (req: Request, res: Response) => {
  const out = await service.completeOnboarding(req.db, req.role);
  await audit(req, 'merchant.onboarding_complete', 'Merchant', req.merchantId, 'Finished company setup');
  res.json(out);
};

// ---- imports
export const template = (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="spendwise-apps-template.csv"');
  res.send(imports.TEMPLATE_CSV);
};

export const previewImport = async (req: Request, res: Response) => {
  res.json(await imports.preview(req.db, req.valid.body.csv));
};

export const importApps = async (req: Request, res: Response) => {
  const out = await imports.applyImport(req.db, req.valid.body.csv, req.valid.body.skipInvalid === true);
  await audit(req, 'import.apps', 'Import', null, `Imported ${out.appsCreated + out.appsUpdated} apps from a spreadsheet`, {
    appsCreated: out.appsCreated, appsUpdated: out.appsUpdated, vendorsCreated: out.vendorsCreated, rowsSkipped: out.rowsSkipped,
  });
  await runEngine(req.db); // new apps may mean new ideas
  invalidateDashboardOnChange(res, req.merchantId);
  res.status(201).json(out);
};

const TEMPLATE_CSV_BY_KIND: Record<string, string> = {
  subscriptions: 'app,seats,price_inr,renewal_date\nSalesforce Sales Cloud,200,1450000,2027-01-14\n',
  procurement: 'po_number,app,seats_requested,contract_end,amount_inr\n',
  employees: 'email,name,team,status,left_on\n',
  usage: 'email,app,last_used_on\n',
  licences: 'email,app,last_used_on\n',
  people: 'email,name,team,status,left_on\n',
  invoices: 'invoice_number,app,paid_on,amount_inr\n',
};
export const templateByKind = (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="spendwise-${req.valid.params.kind}-template.csv"`);
  res.send(TEMPLATE_CSV_BY_KIND[req.valid.params.kind]);
};

// ---- sample data
export const seedSample = async (req: Request, res: Response) => {
  const out = await service.seedSample(req.db);
  await audit(req, 'seed.sample', 'Merchant', req.merchantId, 'Loaded sample data', {
    apps: out.apps, people: out.people, vendors: out.vendors,
  });
  invalidateDashboardOnChange(res, req.merchantId);
  res.status(201).json(out);
};

// ---- invites
export const listInvites = async (req: Request, res: Response) => {
  res.json(await service.listInvites(req.db));
};

export const createInvites = async (req: Request, res: Response) => {
  const actor = await User.findById(req.user.id).select('name');
  const results = await service.createInvites(req.db, { id: req.user.id, name: actor?.name ?? 'A colleague' }, req.valid.body);
  for (const r of results.filter((x) => x.inviteId)) {
    await audit(req, 'invite.create', 'Invite', r.inviteId, `Invited ${r.email} as ${r.role}`, { email: r.email, role: r.role, outcome: r.status });
  }
  res.status(201).json({ results, ...service.summariseInvites(results) });
};
