import { primaryWebOrigin } from '../config/env';
import { notFound, unprocessable, validation } from '../lib/errors';
import { logger } from '../lib/logger';
import { sendMail } from '../lib/mailer';
import { contractReminderMail } from '../lib/mailTemplates';
import { notify } from '../lib/notify';
import { moneyOut } from '../lib/money';
import { signedFileUrl } from '../lib/signedUrl';
import type { TenantDb } from '../lib/tenant';
import { App, Contract, ContractFile, ContractReminder, Membership, Merchant, User, Vendor } from '../models';
import type { ContractFilter, CreateContractInput, ListContractsQuery, UpdateContractInput } from '../validators/contracts';

const DAY = 24 * 3600 * 1000;
const IST_OFFSET_MS = 330 * 60 * 1000;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const todayIst = (now: Date = new Date()) => isoDay(new Date(now.getTime() + IST_OFFSET_MS));
export const addDays = (iso: string, days: number) => isoDay(new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY));
export const daysBetween = (fromIso: string, toIso: string) =>
  Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY);
export const noticeDateOf = (endDate: string, noticeDays: number) => addDays(endDate, -noticeDays);
export const daysToNotice = (endDate: string, noticeDays: number, today: string) =>
  daysBetween(today, noticeDateOf(endDate, noticeDays));

export const NOTICE_WINDOW_DAYS = 30;
export const REMINDER_DAYS = [30, 7, 1] as const;

export function termYears(startDate: string, endDate: string) {
  return Math.max(1, Math.round(daysBetween(startDate, endDate) / 365));
}

export type ContractStatus = 'DECIDE_NOW' | 'IN_APPROVAL' | 'DOCUMENT_MISSING' | 'ACTIVE';

export function statusOf(c: {
  inApproval: boolean;
  hasDocument: boolean;
  autoRenew: boolean;
  daysToNotice: number;
}): ContractStatus {
  if (c.inApproval) return 'IN_APPROVAL';
  if (!c.hasDocument) return 'DOCUMENT_MISSING';
  if (c.autoRenew && c.daysToNotice >= 0 && c.daysToNotice <= NOTICE_WINDOW_DAYS) return 'DECIDE_NOW';
  return 'ACTIVE';
}

const STATUS_ORDER: Record<ContractStatus, number> = { DECIDE_NOW: 0, IN_APPROVAL: 1, DOCUMENT_MISSING: 2, ACTIVE: 2 };

type ContractRow = Contract & {
  app?: { id: string; name: string; seatsPurchased: number; ownerUserId: string | null } | null;
  vendor?: { id: string; name: string } | null;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function serializeContract(c: ContractRow, today = todayIst()) {
  const noticeDate = noticeDateOf(c.endDate, c.noticeDays);
  const left = daysBetween(today, noticeDate);
  const hasDocument = c.fileKey !== null;
  const years = termYears(c.startDate, c.endDate);
  const valuePerYear = round2(c.value / years);
  const seats = c.app?.seatsPurchased ?? 0;
  return {
    id: c.id,
    reference: c.reference,
    app: c.app ? { id: c.app.id, name: c.app.name } : null,
    vendor: { id: c.vendorId, name: c.vendor?.name ?? '' },
    appName: c.app?.name ?? null,
    vendorName: c.vendor?.name ?? '',
    startDate: c.startDate,
    endDate: c.endDate,
    renewalDate: c.renewalDate ?? c.endDate,
    noticeDays: c.noticeDays,
    noticeDate,
    daysToNotice: left,
    noticeDaysLeft: left,
    value: moneyOut(c.value),
    valuePerYear: moneyOut(valuePerYear),
    autoRenew: c.autoRenew,
    hasDocument,
    document: hasDocument ? { fileName: c.fileName ?? 'contract.pdf' } : null,
    status: statusOf({ inApproval: c.inApproval, hasDocument, autoRenew: c.autoRenew, daysToNotice: left }),
    inApproval: c.inApproval,
    extractedBy: c.extractedBy,
    reviewClause: c.reviewClause,
    renewalTermMonths: years * 12,
    pricePerSeat: seats > 0 ? Math.round(valuePerYear / seats) : 0,
    purchaseOrder: c.reference,
    documentUrl: null as string | null,
    updatedAt: c.updatedAt.toISOString(),
  };
}

export type ContractOut = ReturnType<typeof serializeContract>;

async function hydrateContracts(db: TenantDb, rows: Contract[]): Promise<ContractRow[]> {
  if (rows.length === 0) return [];
  const appIds = [...new Set(rows.map((r) => r.appId).filter((x): x is string => !!x))];
  const vendorIds = [...new Set(rows.map((r) => r.vendorId))];
  const [apps, vendors] = await Promise.all([
    appIds.length ? db.find(App, { _id: { $in: appIds } }).select('_id name seatsPurchased ownerUserId').lean() : Promise.resolve([]),
    db.find(Vendor, { _id: { $in: vendorIds } }).select('_id name').lean(),
  ]);
  const aMap = new Map(apps.map((a) => [a._id, { id: a._id, name: a.name, seatsPurchased: a.seatsPurchased, ownerUserId: a.ownerUserId }]));
  const vMap = new Map(vendors.map((v) => [v._id, { id: v._id, name: v.name }]));
  return rows.map((r) =>
    Object.assign(r, {
      app: r.appId ? (aMap.get(r.appId) ?? null) : null,
      vendor: vMap.get(r.vendorId) ?? null,
    }),
  );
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

const matches: Record<ContractFilter, (c: ContractOut) => boolean> = {
  notice30: (c) => c.daysToNotice >= 0 && c.daysToNotice <= NOTICE_WINDOW_DAYS,
  autoRenew: (c) => c.autoRenew,
  missingDocument: (c) => !c.hasDocument,
  decideNow: (c) => c.status === 'DECIDE_NOW',
  inApproval: (c) => c.status === 'IN_APPROVAL',
};

function haystack(c: ContractOut) {
  return [c.appName, c.vendorName, c.reference].filter(Boolean).join(' ').toLowerCase();
}

export async function listContracts(db: TenantDb, q: ListContractsQuery, today = todayIst()) {
  const raw = await db.find(Contract, q.subscriptionId ? { appId: q.subscriptionId } : {});
  const rows = await hydrateContracts(db, raw);
  const all = rows
    .map((r) => serializeContract(r, today))
    .sort(
      (a, b) =>
        STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
        a.endDate.localeCompare(b.endDate) ||
        a.id.localeCompare(b.id),
    );

  const count = (f: ContractFilter) => all.filter(matches[f]).length;
  const counts = {
    all: all.length,
    notice30: count('notice30'),
    autoRenew: count('autoRenew'),
    missingDocument: count('missingDocument'),
    decideNow: count('decideNow'),
    inApproval: count('inApproval'),
  };
  const summary = {
    contracts: all.length,
    valuePerYear: moneyOut(round2(all.reduce((s, c) => s + c.valuePerYear.value, 0))),
    noticeIn30Days: counts.notice30,
    decideNow: counts.decideNow,
    autoRenew: counts.autoRenew,
    missingDocument: counts.missingDocument,
  };

  const needle = q.q?.toLowerCase() ?? '';
  const filtered = all.filter((c) => (!q.filter || matches[q.filter](c)) && (!needle || haystack(c).includes(needle)));

  const offset = q.cursor ? decodeOffset(q.cursor) : 0;
  const items = filtered.slice(offset, offset + q.limit);
  const next = offset + q.limit;

  if (q.subscriptionId) {
    for (const item of items) item.documentUrl = await documentUrlFor(db, item.id);
  }

  return { items, nextCursor: next < filtered.length ? encodeOffset(next) : null, total: filtered.length, counts, summary };
}

async function findContract(db: TenantDb, id: string): Promise<ContractRow> {
  const c = await db.findById(Contract, id);
  if (!c) throw notFound('Contract not found');
  const [hydrated] = await hydrateContracts(db, [c]);
  return hydrated;
}

export async function getContract(db: TenantDb, id: string) {
  return serializeContract(await findContract(db, id));
}

async function checkLinks(db: TenantDb, vendorId: string, appId: string | null | undefined) {
  const vendor = await db.findById(Vendor, vendorId).select('_id mergedIntoId').lean();
  if (!vendor) throw validation({ vendorId: 'Choose a vendor from your company' });
  if (vendor.mergedIntoId) throw unprocessable('This vendor was merged into another. Choose that one.', 'VENDOR_MERGED');
  if (appId) {
    const app = await db.findById(App, appId).select('_id vendorId').lean();
    if (!app) throw validation({ appId: 'Choose a subscription from your company' });
    if (app.vendorId && app.vendorId !== vendorId) {
      throw unprocessable('This subscription is billed by a different vendor.', 'APP_VENDOR_MISMATCH');
    }
  }
}

export async function createContract(db: TenantDb, input: CreateContractInput, today = todayIst()) {
  await checkLinks(db, input.vendorId, input.appId);
  const created = await db.create(Contract, {
    vendorId: input.vendorId,
    appId: input.appId ?? null,
    reference: input.reference ?? null,
    startDate: input.startDate,
    endDate: input.endDate,
    renewalDate: input.renewalDate ?? null,
    noticeDays: input.noticeDays,
    value: input.value,
    autoRenew: input.autoRenew,
    extractedBy: input.extractedBy,
    reviewClause: input.reviewClause ?? null,
  });
  await rescheduleReminders(db, created, today);
  return serializeContract(await findContract(db, created.id), today);
}

const DATE_FIELDS = ['startDate', 'endDate', 'renewalDate', 'noticeDays'] as const;

export async function updateContract(db: TenantDb, id: string, patch: UpdateContractInput, today = todayIst()) {
  const c = await findContract(db, id);
  const startDate = patch.startDate ?? c.startDate;
  const endDate = patch.endDate ?? c.endDate;
  if (endDate <= startDate) throw validation({ endDate: 'End date must be after the start date' });

  const changed = (Object.keys(patch) as (keyof UpdateContractInput)[]).filter(
    (k) => patch[k] !== undefined && patch[k] !== (c as unknown as Record<string, unknown>)[k],
  );
  const before = { startDate: c.startDate, endDate: c.endDate, renewalDate: c.renewalDate, noticeDays: c.noticeDays };
  Object.assign(c, patch);
  await c.save();
  const datesChanged = DATE_FIELDS.some((k) => changed.includes(k));
  if (datesChanged) await rescheduleReminders(db, c, today);
  return { contract: serializeContract(await findContract(db, id), today), changed, datesChanged, before };
}

export async function attachFile(
  db: TenantDb,
  id: string,
  file: { buffer: Buffer; originalname: string; size: number; mimetype?: string },
  userId: string,
) {
  const c = await findContract(db, id);
  const mimeType = file.mimetype ?? 'application/pdf';
  const fileName = cleanFileName(file.originalname, mimeType);
  const stored = await db.create(ContractFile, {
    contractId: c.id,
    fileName,
    mimeType,
    sizeBytes: file.size,
    data: file.buffer,
    uploadedBy: userId,
  });
  const replaced = c.fileKey;
  c.fileKey = stored.id;
  c.fileName = fileName;
  await c.save();
  if (replaced) await db.deleteOne(ContractFile, { _id: replaced, contractId: c.id });
  return { contract: serializeContract(await findContract(db, id)), replaced: replaced !== null, fileName };
}

const EXTENSION: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'image/png': 'png',
  'image/jpeg': 'jpg',
};

export function cleanFileName(name: string, mimeType = 'application/pdf') {
  const ext = EXTENSION[mimeType] ?? 'pdf';
  const base = name.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\x00-\x1f\x7f"]/g, '').trim().slice(0, 146);
  if (!clean) return `contract.${ext}`;
  const hasExt = ext === 'jpg' ? /\.jpe?g$/i.test(clean) : new RegExp(`\\.${ext}$`, 'i').test(clean);
  return hasExt ? clean : `${clean}.${ext}`;
}

async function documentUrlFor(db: TenantDb, contractId: string) {
  const c = await db.findById(Contract, contractId).select('_id fileKey').lean();
  return c?.fileKey ? signedFileUrl(c.fileKey, db.merchantId).url : null;
}

export async function fileLink(db: TenantDb, id: string) {
  const c = await db.findById(Contract, id).select('_id fileKey fileName').lean();
  if (!c) throw notFound('Contract not found');
  if (!c.fileKey) throw notFound('This contract has no document yet');
  return { ...signedFileUrl(c.fileKey, db.merchantId), fileName: c.fileName ?? 'contract.pdf' };
}

export async function readFile(db: TenantDb, fileKey: string) {
  return db.findById(ContractFile, fileKey);
}

export function reminderDates(endDate: string, noticeDays: number, today: string) {
  const notice = noticeDateOf(endDate, noticeDays);
  return REMINDER_DAYS.map((d) => ({ daysBefore: d, remindOn: addDays(notice, -d) })).filter((r) => r.remindOn >= today);
}

export async function rescheduleReminders(db: TenantDb, c: Contract, today = todayIst()) {
  await db.deleteMany(ContractReminder, { contractId: c.id, sentAt: null });
  const dates = reminderDates(c.endDate, c.noticeDays, today);
  if (dates.length === 0) return [];
  return db.insertMany(
    ContractReminder,
    dates.map((d) => ({ contractId: c.id, ...d })),
  );
}

async function reminderRecipients(db: TenantDb, appOwnerId: string | null) {
  const rows = await Membership.find({
    merchantId: db.merchantId,
    role: { $in: ['OWNER', 'ADMIN', 'PROCUREMENT'] },
  })
    .select('userId')
    .lean();
  return [...new Set([...rows.map((r) => r.userId), ...(appOwnerId ? [appOwnerId] : [])])];
}

export async function sendDueReminders(db: TenantDb, today = todayIst()) {
  const due = await db.find(ContractReminder, { remindOn: { $lte: today }, sentAt: null });
  if (due.length === 0) return { due: 0, sent: 0 };
  const merchant = await Merchant.findById(db.merchantId).select('name slug').lean();
  const companyName = merchant?.name ?? 'SpendWise AI';
  const basePath = merchant?.slug ? `${primaryWebOrigin()}/m/${merchant.slug}` : primaryWebOrigin();
  let sent = 0;
  for (const r of due) {
    const raw = await db.findById(Contract, r.contractId);
    const c = raw ? (await hydrateContracts(db, [raw]))[0] : null;
    if (c) {
      const out = serializeContract(c, today);
      if (out.daysToNotice >= 0) {
        const name = out.appName ?? out.reference ?? out.vendorName;
        const when = out.daysToNotice === 0 ? 'today' : out.daysToNotice === 1 ? 'tomorrow' : `in ${out.daysToNotice} days`;
        const to = await reminderRecipients(db, c.app?.ownerUserId ?? null);
        const title = `Last day to change ${name} is ${when}`;
        const body = `${name} (${out.vendorName}) ${out.autoRenew ? 'renews on its own' : 'ends'} on ${out.endDate}. Decide before ${out.noticeDate}.`;
        await notify(to, 'contract.notice', title, body, `/contracts?contract=${c.id}`);
        if (to.length > 0) {
          const users = await User.find({ _id: { $in: to } }).select('email').lean();
          const link = `${basePath}/contracts?contract=${c.id}`;
          for (const u of users) {
            try {
              await sendMail(contractReminderMail(u.email, companyName, title, body, link));
            } catch (err) {
              logger.error({ merchantId: db.merchantId, contractId: c.id, to: u.email, err: (err as Error).message }, 'contract reminder mail failed');
            }
          }
        }
        sent += 1;
      }
    }
    r.sentAt = new Date();
    await r.save();
  }
  return { due: due.length, sent };
}
