import type { AiConfig } from '../../lib/ai';
import { forbidden, notFound, unprocessable, AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { simplePdf } from '../../lib/pdf';
import { paginate } from '../../lib/pagination';
import { withTenant, type TenantDb } from '../../lib/tenant';
import type { ContractDocMime } from '../../middleware/upload';
import { App, Contract, ContractExtractJob, Merchant, Subscription, Vendor } from '../../models';
import type { ExtractStage } from '../../models/ContractExtractJob';
import type { Role } from '../../models/Membership';
import { normaliseVendorName } from '../../models/Vendor';
import type { FromJobInput } from '../../validators/contracts';
import { attachFile, cleanFileName, createContract, todayIst } from '../contracts.service';
import { vendorFor, yearly } from '../subscriptions.service';
import { extractTerms, type FoundFields } from './extractTerms';
import { readDocument, UnreadableError, type Progress } from './readDocument';

export const STALE_AFTER_MS = 10 * 60 * 1000;
export const KEEP_DAYS = 30;

export interface JobMatch {
  vendor: { id: string; name: string } | null;
  subscription: { id: string; appId: string; name: string } | null;
}

export type JobPreview = { kind: 'pdf' | 'image' } | { kind: 'text'; pages: string[] };

export const SAMPLE_FILE_NAME = 'sample-contract.pdf';

export const SAMPLE_LINES = [
  'Order form ADB-2026-0142',
  '',
  'Vendor: Adobe',
  'Product: Adobe Creative Cloud',
  'Plan: Creative Cloud for teams, all apps',
  'Term: 3 Jan 2026 to 2 Jan 2027',
  'Seats: 140 named users',
  'Price: INR 2,450 per seat per year',
  'Total: INR 3,43,000 a year, billed annually in advance',
  '',
  'Renewal: this order renews automatically for another 12 months',
  "unless either party gives 30 days' written notice before the end of the term.",
  '',
  'Payment: 30 days from the invoice date.',
];

export const sampleContractPdf = () => simplePdf('Adobe Creative Cloud: order form', SAMPLE_LINES);

type JobRow = ContractExtractJob;

export function serializeJob(j: JobRow) {
  return {
    id: j.id,
    status: j.status,
    stage: j.stage,
    page: j.page,
    pages: j.pages,
    fileName: j.fileName,
    fileMime: j.fileMime,
    sizeBytes: j.sizeBytes,
    isSample: j.isSample,
    fields: (j.fields as FoundFields | null) ?? null,
    match: (j.match as JobMatch | null) ?? { vendor: null, subscription: null },
    preview: (j.preview as JobPreview | null) ?? null,
    source: j.source,
    error: j.error,
    contractId: j.contractId,
    createdAt: j.createdAt.toISOString(),
    updatedAt: j.updatedAt.toISOString(),
  };
}
export type JobOut = ReturnType<typeof serializeJob>;

function summary(j: JobRow) {
  const match = j.match as JobMatch | null;
  const fields = j.fields as FoundFields | null;
  return {
    id: j.id,
    fileName: j.fileName,
    status: j.status,
    appName: match?.subscription?.name ?? fields?.app.value ?? null,
    contractId: j.contractId,
    createdAt: j.createdAt.toISOString(),
  };
}

export async function createJob(
  db: TenantDb,
  userId: string,
  file: { buffer: Buffer; originalname: string; size: number; mimetype: string },
  isSample = false,
) {
  const job = await db.create(ContractExtractJob, {
    createdBy: userId,
    fileName: cleanFileName(file.originalname, file.mimetype),
    fileMime: file.mimetype,
    sizeBytes: file.size,
    fileData: file.buffer,
    isSample,
    status: 'QUEUED',
    stage: 'UPLOADED',
  });
  return job.id;
}

export async function createSampleJob(db: TenantDb, userId: string) {
  const buffer = sampleContractPdf();
  return createJob(db, userId, { buffer, originalname: SAMPLE_FILE_NAME, size: buffer.length, mimetype: 'application/pdf' }, true);
}

async function findJob(db: TenantDb, id: string) {
  const job = await db.findById(ContractExtractJob, id);
  if (!job) throw notFound("We couldn't find that reading");
  return job;
}

export async function getJob(db: TenantDb, id: string) {
  return serializeJob(await findJob(db, id));
}

export async function listJobs(db: TenantDb, q: { limit: number; cursor?: string }) {
  const { rows, nextCursor } = await paginate(ContractExtractJob, {
    where: { merchantId: db.merchantId },
    limit: q.limit,
    cursor: q.cursor,
  });
  return { items: rows.map(summary), nextCursor };
}

export async function readJobFile(db: TenantDb, id: string) {
  const job = await db.findById(ContractExtractJob, id).select('+fileData');
  if (!job) throw notFound("We couldn't find that reading");
  if (!job.fileData || job.fileData.length === 0) throw notFound('This file was removed after the contract was saved. Open it from Contracts.');
  return { data: job.fileData, mime: job.fileMime, fileName: job.fileName };
}

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export async function matchTerms(db: TenantDb, vendorName: string | null, appName: string | null): Promise<JobMatch> {
  let vendor: JobMatch['vendor'] = null;
  if (vendorName) {
    const wanted = normaliseVendorName(vendorName);
    const all = await db.find(Vendor).select('_id name normalisedName mergedIntoId').lean();
    const hit = all.find((v) => !v.mergedIntoId && (v.normalisedName ?? normaliseVendorName(v.name)) === wanted);
    if (hit) vendor = { id: hit._id, name: hit.name };
  }

  const [rawSubs, apps] = await Promise.all([
    db.find(Subscription, { status: { $ne: 'CANCELLED' } }).select('_id appId vendorId').lean(),
    db.find(App).select('_id name vendorId').lean(),
  ]);
  const appById = new Map(apps.map((a) => [a._id, a]));
  const subs = rawSubs
    .map((s) => {
      const a = appById.get(s.appId);
      if (!a) return null;
      return { id: s._id, app_id: s.appId, name: a.name, vendor_id: s.vendorId ?? a.vendorId ?? null };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.name.localeCompare(b.name));

  const score = (s: (typeof subs)[number]) => {
    let n = 0;
    if (appName) {
      const [a, b] = [words(appName), words(s.name)];
      if (a === b) n += 4;
      else if (a && b && (a.includes(b) || b.includes(a))) n += 2;
    }
    if (vendor && s.vendor_id === vendor.id) n += 1;
    return n;
  };
  const ranked = subs.map((s) => ({ s, n: score(s) })).filter((x) => x.n > 0).sort((x, y) => y.n - x.n);
  const best = ranked[0];
  const onlyVendor = best && best.n === 1 && ranked.filter((x) => x.n === 1).length > 1;
  const sub = best && !onlyVendor ? best.s : null;
  return { vendor, subscription: sub ? { id: sub.id, appId: sub.app_id, name: sub.name } : null };
}

const update = (merchantId: string, id: string, patch: Partial<Record<string, unknown>>) =>
  withTenant(merchantId, (db) => db.updateOne(ContractExtractJob, { _id: id }, { $set: patch }));

export async function runExtractJob(merchantId: string, jobId: string, aiConfig?: AiConfig): Promise<void> {
  try {
    const job = await withTenant(merchantId, (db) => db.findById(ContractExtractJob, jobId).select('+fileData'));
    if (!job || job.status !== 'QUEUED') return;
    await update(merchantId, jobId, { status: 'READING', stage: 'READING_TEXT' satisfies ExtractStage, page: 0 });

    const progress: Progress = ({ stage, page, pages }) => update(merchantId, jobId, { stage, page, pages }).then(() => undefined);
    const doc = await readDocument(job.fileData, job.fileMime as ContractDocMime, progress);
    await update(merchantId, jobId, { stage: 'FINDING_TERMS', page: doc.pages.length, pages: doc.pages.length });

    const { fields, source } = await extractTerms(doc.pages, aiConfig);
    await update(merchantId, jobId, { stage: 'MATCHING' });

    const match = await withTenant(merchantId, (db) => matchTerms(db, fields.vendor.value, fields.app.value));
    await update(merchantId, jobId, { status: 'DONE', stage: 'DONE', fields, match, preview: doc.preview, source, error: null });
  } catch (e) {
    const error = e instanceof UnreadableError ? e.message : 'Something went wrong while reading this file. Try again.';
    if (!(e instanceof UnreadableError)) logger.error({ jobId, err: (e as Error).message }, 'contract reading failed');
    await update(merchantId, jobId, { status: 'FAILED', error }).catch(() => undefined);
  }
}

export const MAX_RUNNING_EXTRACT_JOBS = 2;

export function makeJobQueue(limit: number) {
  let running = 0;
  const waiting: (() => Promise<void>)[] = [];
  const pump = () => {
    while (running < limit && waiting.length > 0) {
      const task = waiting.shift()!;
      running++;
      void task()
        .catch(() => undefined)
        .finally(() => {
          running--;
          pump();
        });
    }
  };
  return {
    add(task: () => Promise<void>) {
      waiting.push(task);
      pump();
    },
    stats: () => ({ running, waiting: waiting.length }),
  };
}

const extractQueue = makeJobQueue(MAX_RUNNING_EXTRACT_JOBS);

export function startExtractJob(merchantId: string, jobId: string) {
  if (process.env.NODE_ENV === 'test' && process.env.RUN_EXTRACT_JOBS !== 'true') return;
  setImmediate(() => extractQueue.add(() => runExtractJob(merchantId, jobId)));
}

export async function failStaleJobs(db: TenantDb, now = new Date()) {
  const res = await db.updateMany(
    ContractExtractJob,
    { status: { $in: ['QUEUED', 'READING'] }, updatedAt: { $lt: new Date(now.getTime() - STALE_AFTER_MS) } },
    { $set: { status: 'FAILED', error: 'Reading stopped before it finished. Try again.' } },
  );
  return res.modifiedCount ?? 0;
}

export async function purgeJobs(db: TenantDb, now = new Date()) {
  const before = new Date(now.getTime() - KEEP_DAYS * 86_400_000);
  const del = await db.deleteMany(ContractExtractJob, { contractId: null, createdAt: { $lt: before } });
  const saved = await db.find(ContractExtractJob, { contractId: { $ne: null } }).select('_id fileData');
  let emptied = 0;
  for (const j of saved) {
    if (j.fileData && j.fileData.length > 0) {
      await db.updateOne(ContractExtractJob, { _id: j.id }, { $set: { fileData: Buffer.alloc(0) } });
      emptied += 1;
    }
  }
  return { deleted: del.deletedCount ?? 0, emptied };
}

async function eachCompany(fn: (db: TenantDb) => Promise<number>) {
  const merchants = await Merchant.find().select('_id').lean();
  let total = 0;
  for (const m of merchants) total += await withTenant(m._id, fn);
  return total;
}

export const failStaleJobsEverywhere = () => eachCompany((db) => failStaleJobs(db));

export const purgeJobsEverywhere = () =>
  eachCompany(async (db) => {
    const r = await purgeJobs(db);
    return r.deleted + r.emptied;
  });

export interface Who { id: string; role: Role }

export function assertMaySave(role: Role, isOwner: boolean) {
  if (['OWNER', 'ADMIN', 'FINANCE', 'PROCUREMENT'].includes(role)) return;
  if (role === 'APP_OWNER' && isOwner) return;
  if (role === 'APP_OWNER') throw forbidden('You can only add contracts for the apps you own', 'NOT_YOUR_APP');
  throw forbidden('Requires one of: OWNER, ADMIN, FINANCE, PROCUREMENT, APP_OWNER');
}

export async function saveFromJob(db: TenantDb, who: Who, input: FromJobInput, today = todayIst()) {
  const job = await db.findById(ContractExtractJob, input.jobId).select('+fileData');
  if (!job) throw notFound("We couldn't find that reading");
  if (job.contractId) throw new AppError(409, 'JOB_ALREADY_SAVED', 'This contract was already saved');
  if (job.status !== 'DONE') throw unprocessable('This file is still being read. Wait for it to finish.', 'JOB_NOT_DONE');

  const sub = await db.findById(Subscription, input.subscriptionId);
  if (!sub) throw notFound('Subscription not found');
  const app = await db.findById(App, sub.appId).select('_id name vendorId ownerUserId').lean();
  assertMaySave(who.role, sub.ownerUserId === who.id || app?.ownerUserId === who.id);

  const f = input.fields;
  const vendorId = sub.vendorId ?? app?.vendorId ?? (await vendorFor(db, f.vendorName)).id;
  const value = Math.round(f.pricePerSeat * f.seats * 100) / 100;

  const created = await createContract(
    db,
    {
      vendorId,
      appId: sub.appId,
      reference: f.reference ?? null,
      startDate: f.startDate,
      endDate: f.endDate,
      renewalDate: f.renewalDate ?? null,
      noticeDays: f.noticeDays,
      value,
      autoRenew: f.autoRenew,
      extractedBy: 'AI',
      reviewClause: null,
    },
    today,
  );
  await db.updateOne(Contract, { _id: created.id }, { $set: { seats: f.seats, source: 'AI_READER', createdBy: who.id } });

  const { contract } = await attachFile(
    db,
    created.id,
    { buffer: job.fileData, originalname: job.fileName, size: job.sizeBytes, mimetype: job.fileMime },
    who.id,
  );

  const renewalDate = f.renewalDate ?? f.endDate;
  const before = { pricePerSeat: sub.pricePerSeat, seatsPaid: sub.seatsPaid, renewalDate: sub.renewalDate, noticeDays: sub.noticeDays };
  sub.pricePerSeat = f.pricePerSeat;
  sub.seatsPaid = f.seats;
  sub.renewalDate = renewalDate;
  sub.noticeDays = f.noticeDays;
  sub.yearlyCost = yearly(f.seats, f.pricePerSeat, sub.billingCycle);
  await sub.save();
  await db.updateOne(App, { _id: sub.appId }, { $set: { renewalDate } });

  job.contractId = created.id;
  await job.save();
  return {
    contract,
    subscription: { id: sub.id, appId: sub.appId, ownerUserId: sub.ownerUserId ?? app?.ownerUserId ?? null, name: app?.name ?? null },
    before,
  };
}
