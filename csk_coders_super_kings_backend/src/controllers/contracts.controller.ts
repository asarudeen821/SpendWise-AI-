import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { sendStoredFile } from '../lib/safeFile';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import { forbidden, notFound } from '../lib/errors';
import { verifyFileToken } from '../lib/signedUrl';
import { withTenant } from '../lib/tenant';
import * as service from '../services/contracts.service';

const label = (c: service.ContractOut) => c.appName ?? c.reference ?? c.vendorName;

export const list = async (req: Request, res: Response) => {
  res.json(await service.listContracts(req.db, req.valid.query));
};

export const get = async (req: Request, res: Response) => {
  res.json(await service.getContract(req.db, req.valid.params.id));
};

export const create = async (req: Request, res: Response) => {
  const contract = await service.createContract(req.db, req.valid.body);
  // Same rule as a contract read with AI: ids only in the audit meta
  await audit(req, 'contract.create', 'Contract', contract.id, `Added contract ${label(contract)}`, {
    contractId: contract.id,
    vendorId: contract.vendor.id,
    appId: contract.app?.id ?? null,
  });
  invalidateDashboardOnChange(res, req.merchantId); // the sidebar's contract count
  res.status(201).json(contract);
};

export const update = async (req: Request, res: Response) => {
  const { contract, changed, datesChanged, before } = await service.updateContract(req.db, req.valid.params.id, req.valid.body);
  if (changed.length > 0) {
    await audit(req, 'contract.update', 'Contract', contract.id, `Updated contract ${label(contract)}`, {
      changed,
      ...(datesChanged
        ? {
            before,
            after: {
              startDate: contract.startDate,
              endDate: contract.endDate,
              renewalDate: contract.renewalDate,
              noticeDays: contract.noticeDays,
            },
            remindersRescheduled: true,
          }
        : {}),
    });
  }
  res.json(contract);
};

/** 302 to a 10-minute link to the document (or { url, expiresAt } with ?as=json). */
export const file = async (req: Request, res: Response) => {
  const link = await service.fileLink(req.db, req.valid.params.id);
  res.setHeader('Cache-Control', 'no-store');
  if (req.valid.query.as === 'json') {
    res.json({ url: link.url, expiresAt: link.expiresAt.toISOString(), fileName: link.fileName });
    return;
  }
  res.redirect(302, link.url);
};

export const upload = async (req: Request, res: Response) => {
  const f = req.file!; // the contractPdf middleware guarantees one PDF
  const { contract, replaced, fileName } = await service.attachFile(req.db, req.valid.params.id, f, req.user.id);
  await audit(
    req,
    replaced ? 'contract.file.replace' : 'contract.file.upload',
    'Contract',
    contract.id,
    `${replaced ? 'Replaced' : 'Uploaded'} the document for ${label(contract)}`,
    { fileName, sizeBytes: f.size },
  );
  res.status(201).json(contract);
};

/**
 * PUBLIC: the signed link itself. The token names the company and the file and is HMAC-signed,
 * so the file is read inside that company's RLS scope only.
 */
export const download = async (req: Request, res: Response) => {
  const claims = verifyFileToken(req.valid.params.token);
  if (claims === 'expired') throw forbidden('This link has expired. Open the document again from Contracts.', 'LINK_EXPIRED');
  if (!claims) throw notFound('Document not found');
  const stored = await withTenant(claims.merchantId, (db) => service.readFile(db, claims.fileKey));
  if (!stored) throw notFound('Document not found');

  // Older rows have no type: those are PDFs. The reader also keeps Word files and scans.
  sendStoredFile(res, { data: stored.data, mime: stored.mimeType || 'application/pdf', fileName: stored.fileName }, { download: req.valid.query.download === '1' });
};
