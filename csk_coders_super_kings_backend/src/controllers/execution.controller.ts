import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import { sendStoredFile } from '../lib/safeFile';
import { invalidateDashboardOnChange } from '../lib/dashboardCache';
import { forbidden, notFound } from '../lib/errors';
import { formatInr } from '../lib/money';
import { verifyFileToken } from '../lib/signedUrl';
import { withTenant } from '../lib/tenant';
import * as service from '../services/execution.service';

const who = (req: Request) => ({ id: req.user.id, role: req.role });

export const list = async (req: Request, res: Response) => {
  res.json(await service.listTasks(req.db, who(req), req.valid.query));
};

export const get = async (req: Request, res: Response) => {
  res.json(await service.getTask(req.db, req.valid.params.id));
};

export const start = async (req: Request, res: Response) => {
  const { before, task } = await service.startTask(req.db, who(req), req.valid.params.id);
  await audit(req, 'execution.start', 'ExecutionTask', task.id, `${req.user.email} started ${task.code}: ${task.title}`, { from: before });
  res.json(task);
};

export const done = async (req: Request, res: Response) => {
  const { before, task } = await service.finishTask(req.db, who(req), req.valid.params.id);
  await audit(req, 'execution.done', 'ExecutionTask', task.id, `${req.user.email} marked ${task.code} done: ${task.title}`, { from: before });
  invalidateDashboardOnChange(res, req.merchantId); // the change is made: "avoided" just grew
  res.json(task);
};

export const retry = async (req: Request, res: Response) => {
  const { before, task } = await service.retryTask(req.db, who(req), req.valid.params.id);
  await audit(req, 'execution.retry', 'ExecutionTask', task.id, `${req.user.email} tried ${task.code} again`, { from: before });
  res.json(task);
};

export const makeManual = async (req: Request, res: Response) => {
  const { assigneeUserId } = req.valid.body;
  const { before, task } = await service.makeManual(req.db, who(req), req.valid.params.id, assigneeUserId);
  await audit(req, 'execution.make_manual', 'ExecutionTask', task.id,
    `${req.user.email} gave ${task.code} to ${task.assignee?.name ?? 'a person'}`, { from: before, assigneeUserId });
  res.json(task);
};

export const evidence = async (req: Request, res: Response) => {
  const file = req.file!; // the upload middleware refuses a request without one
  const out = await service.attachEvidence(req.db, who(req), req.valid.params.id, {
    kind: req.valid.body.kind,
    amount: req.valid.body.amount,
    file,
  });
  await audit(req, 'execution.evidence', 'ExecutionTask', out.task.id,
    `${req.user.email} attached proof to ${out.task.code}`, { kind: out.kind, fileName: out.evidence.fileName, sizeBytes: out.evidence.sizeBytes });
  res.status(201).json(out.task);
};

export const verify = async (req: Request, res: Response) => {
  const out = await service.verifyTask(req.db, who(req), req.valid.params.id, req.valid.body);
  await audit(req, 'execution.verify', 'ExecutionTask', out.task.id,
    `${req.user.email} verified ${out.task.code}: ${formatInr(out.realisedAmount)} a year is now realised`,
    { realisedAmount: out.realisedAmount });
  invalidateDashboardOnChange(res, req.merchantId); // realised just grew
  res.json({
    task: out.task,
    stages: out.stages,
    realised: { amount: out.stages.realised.amount, amountFormatted: out.stages.realised.amountFormatted },
    message: `${formatInr(out.realisedAmount)} a year now counts as realised. In total ${out.stages.realised.amountFormatted} is realised.`,
  });
};

/**
 * Public, no Bearer token: a browser opens it from a link, and the link itself is the permission. It is
 * signed, lasts 10 minutes, and names the company, so the file is read inside that company's RLS scope only.
 */
export const download = async (req: Request, res: Response) => {
  const claims = verifyFileToken(req.valid.params.token);
  if (claims === 'expired') throw forbidden('This link has expired. Open the proof again from Execution.', 'LINK_EXPIRED');
  if (!claims || !claims.fileKey.startsWith('exe:')) throw notFound('Document not found');
  const stored = await withTenant(claims.merchantId, (db) => service.readEvidence(db, claims.fileKey.slice(4)));
  if (!stored) throw notFound('Document not found');

  sendStoredFile(res, { data: stored.data, mime: stored.mimeType, fileName: stored.fileName }, { download: req.valid.query?.download === '1' });
};

export const assignees = async (req: Request, res: Response) => {
  res.json(await service.assignableMembers(req.db));
};
