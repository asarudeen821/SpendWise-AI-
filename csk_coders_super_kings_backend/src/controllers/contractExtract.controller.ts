import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { sendStoredFile } from '../lib/safeFile';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import { notify } from '../lib/notify';
import type * as contracts from '../services/contracts.service';
import { formatDay } from '../services/vendors.service';
import * as service from '../services/contracts/extract.service';
import type { FromJobInput } from '../validators/contracts';

/*
 * Read a contract with AI. Uploading answers 202 with the job id at once; the reading runs after the response,
 * once the request's transaction has committed, and the screen polls GET /extract/:jobId.
 */

/** Starts the reading only after the response is sent (the job row must be committed first). */
const startAfterResponse = (req: Request, res: Response, jobId: string) => {
  const merchantId = req.merchantId;
  res.on('finish', () => {
    if (res.statusCode === 202) service.startExtractJob(merchantId, jobId);
  });
};

export const extract = async (req: Request, res: Response) => {
  const f = req.file!; // contractUpload guarantees one PDF, Word file, PNG or JPG
  const jobId = await service.createJob(req.db, req.user.id, f);
  // ids and sizes only: no file name in the audit log
  await audit(req, 'contract.extract.start', 'ContractExtractJob', jobId, 'Started reading a contract with AI', {
    jobId,
    fileMime: f.mimetype,
    sizeBytes: f.size,
    isSample: false,
  });
  startAfterResponse(req, res, jobId);
  res.status(202).json({ jobId });
};

export const sample = async (req: Request, res: Response) => {
  const jobId = await service.createSampleJob(req.db, req.user.id);
  await audit(req, 'contract.extract.start', 'ContractExtractJob', jobId, 'Started reading the sample contract', {
    jobId,
    fileMime: 'application/pdf',
    isSample: true,
  });
  startAfterResponse(req, res, jobId);
  res.status(202).json({ jobId });
};

export const list = async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await service.listJobs(req.db, req.valid.query));
};

export const get = async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await service.getJob(req.db, req.valid.params.jobId));
};

/** The uploaded file itself, for the preview. Only the company that uploaded it can see it (RLS). */
export const file = async (req: Request, res: Response) => {
  const stored = await service.readJobFile(req.db, req.valid.params.jobId);
  sendStoredFile(res, { data: stored.data, mime: stored.mime, fileName: stored.fileName }, { download: false });
};

const label = (c: contracts.ContractOut) => c.appName ?? c.reference ?? c.vendorName;

/** POST /api/contracts with a jobId: save what the reading found, after a person checked it. */
export const saveFromJob = async (req: Request, res: Response) => {
  const body = req.valid.body as FromJobInput;
  const { contract, subscription } = await service.saveFromJob(req.db, { id: req.user.id, role: req.role }, body);
  // Audit meta holds ids only: dates, money and seats stay on the contract row, not in the log
  await audit(req, 'contract.create', 'Contract', contract.id, `Added contract ${label(contract)} (read with AI)`, {
    contractId: contract.id,
    jobId: body.jobId,
    subscriptionId: subscription.id,
    appId: contract.app?.id ?? null,
  });
  // The app's owner hears about it when someone else added it.
  if (subscription.ownerUserId && subscription.ownerUserId !== req.user.id) {
    await notify(
      [subscription.ownerUserId],
      'contract.added',
      `Contract added for ${label(contract)}`,
      `The last day to change it is ${formatDay(contract.noticeDate)}.`,
      `/contracts?contract=${contract.id}`,
    );
  }
  invalidateDashboardOnChange(res, req.merchantId); // contract count, renewals and spend change
  res.status(201).json(contract);
};
