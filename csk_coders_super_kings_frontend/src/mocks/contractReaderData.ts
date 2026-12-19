import type {
  ExtractJob,
  ExtractJobSummary,
  ExtractStage,
  FieldKey,
  FoundField,
  FoundFields,
  JobMatch,
  SaveFromJob,
} from '@/api/contractReader';
import type { ContractListItem } from '@/api/contracts';
import { createFromJobMock } from './contractsData';
import { subscriptionsFor } from './subscriptionsData';

/*
 * Read a contract with AI, mocked with the backend's shapes (services/contracts/extract.service.ts).
 * A job moves on one step each time it is polled (not by timers), so tests are deterministic:
 * QUEUED -> READING page 1..n -> FINDING_TERMS -> MATCHING -> DONE (or FAILED).
 */

export const MAX_BYTES = 20 * 1024 * 1024;
const DAY = 24 * 3600 * 1000;

const HIGH = 0.7;
const field = <T>(
  value: T | null,
  confidence: number,
  quote: string | null,
  page: number | null,
): FoundField<T> => ({
  value,
  confidence,
  flag: value === null || confidence < HIGH ? 'CHECK' : 'HIGH',
  quote,
  page,
});

/** What the sample contract gives (Adobe Creative Cloud): sure of everything but the notice period. */
export const SAMPLE_FIELDS: FoundFields = {
  vendor: field('Adobe', 0.96, 'Vendor: Adobe', 1),
  app: field('Adobe Creative Cloud', 0.93, 'Product: Adobe Creative Cloud', 1),
  startDate: field('2026-01-03', 0.94, 'Term: 3 Jan 2026 to 2 Jan 2027', 1),
  endDate: field('2027-01-02', 0.94, 'Term: 3 Jan 2026 to 2 Jan 2027', 1),
  renewalDate: field('2027-01-03', 0.81, '…renews automatically for another 12 months…', 1),
  noticeDays: field(
    30,
    0.62,
    "…unless either party gives 30 days' written notice before the end of the term.",
    1,
  ),
  pricePerSeat: field(2450, 0.9, 'Price: INR 2,450 per seat per year', 1),
  currency: field('INR', 0.98, 'Price: INR 2,450 per seat per year', 1),
  seats: field(140, 0.92, 'Seats: 140 named users', 1),
  autoRenew: field(true, 0.88, 'Renewal: this order renews automatically for another 12 months', 1),
};

/** What an uploaded order form gives (Zoom Business): the seats are unclear. */
export const UPLOAD_FIELDS: FoundFields = {
  vendor: field('Zoom Video Communications', 0.91, 'Vendor: Zoom Video Communications', 1),
  app: field('Zoom Business', 0.9, 'Product: Zoom Business', 1),
  startDate: field('2026-04-01', 0.9, 'Term: 1 Apr 2026 to 31 Mar 2027', 2),
  endDate: field('2027-03-31', 0.9, 'Term: 1 Apr 2026 to 31 Mar 2027', 2),
  renewalDate: field('2027-04-01', 0.78, '…renews automatically unless cancelled…', 3),
  noticeDays: field(60, 0.86, "…with 60 days' prior written notice.", 3),
  pricePerSeat: field(1950, 0.84, 'INR 1,950 per user per year', 2),
  currency: field('INR', 0.97, 'INR 1,950 per user per year', 2),
  seats: field(300, 0.55, 'Licenses: 300 users', 2),
  autoRenew: field(true, 0.83, 'Renews automatically unless cancelled', 3),
};

interface MockJob extends ExtractJob {
  /** How the job ends when polled to the end. */
  outcome: 'DONE' | 'FAILED';
  result: FoundFields;
  failure: string;
}

const store = new Map<string, MockJob[]>();
let seq = 0;

const jobsOf = (companyId: string | null): MockJob[] => {
  const key = companyId ?? '';
  if (!store.has(key)) store.set(key, seed(companyId));
  return store.get(key)!;
};

const match = (companyId: string | null, fields: FoundFields): JobMatch => {
  const appName = fields.app.value?.toLowerCase() ?? '';
  const sub = subscriptionsFor(companyId).find((s) => s.name.toLowerCase() === appName);
  return {
    vendor: fields.vendor.value
      ? {
          id: `v-${fields.vendor.value.toLowerCase().replace(/\W+/g, '-')}`,
          name: fields.vendor.value,
        }
      : null,
    subscription: sub ? { id: sub.id, appId: sub.id, name: sub.name } : null,
  };
};

function newJob(
  file: { name: string; mime: string; size: number },
  opts: {
    isSample?: boolean;
    outcome?: 'DONE' | 'FAILED';
    result?: FoundFields;
    failure?: string;
    pages?: number;
    at?: Date;
  } = {},
): MockJob {
  seq += 1;
  const at = (opts.at ?? new Date()).toISOString();
  const result = opts.result ?? (opts.isSample ? SAMPLE_FIELDS : UPLOAD_FIELDS);
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    status: 'QUEUED',
    stage: 'UPLOADED',
    page: null,
    pages: opts.pages ?? (opts.isSample ? 1 : 3),
    fileName: file.name,
    fileMime: file.mime,
    sizeBytes: file.size,
    isSample: opts.isSample ?? false,
    fields: null,
    match: { vendor: null, subscription: null },
    preview: null,
    source: null,
    error: null,
    contractId: null,
    createdAt: at,
    updatedAt: at,
    outcome: opts.outcome ?? 'DONE',
    result,
    failure:
      opts.failure ??
      "We couldn't find any text in this image. Try a sharper photo, or enter the terms by hand.",
  };
}

/** Moves a job on one step (what the backend would have done by the next poll). */
function advance(companyId: string | null, j: MockJob) {
  if (j.status === 'DONE' || j.status === 'FAILED') return;
  const pages = j.pages ?? 1;
  const step = (stage: ExtractStage, extra: Partial<MockJob> = {}) =>
    Object.assign(j, { stage, ...extra });
  if (j.status === 'QUEUED') step('READING_TEXT', { status: 'READING', page: 1 });
  else if (j.stage === 'READING_TEXT' && (j.page ?? 0) < pages)
    step('READING_TEXT', { page: (j.page ?? 0) + 1 });
  else if (j.stage === 'READING_TEXT' && j.outcome === 'FAILED')
    Object.assign(j, { status: 'FAILED', error: j.failure });
  else if (j.stage === 'READING_TEXT' || j.stage === 'OCR') step('FINDING_TERMS');
  else if (j.stage === 'FINDING_TERMS') step('MATCHING');
  else finish(companyId, j);
  j.updatedAt = new Date().toISOString();
}

function finish(companyId: string | null, j: MockJob) {
  Object.assign(j, {
    status: 'DONE',
    stage: 'DONE',
    page: j.pages,
    fields: j.result,
    match: match(companyId, j.result),
    preview: j.fileMime.includes('wordprocessingml')
      ? {
          kind: 'text',
          pages: [
            'ORDER FORM\n\nVendor: Zoom Video Communications\nProduct: Zoom Business\n\nTerm: 1 Apr 2026 to 31 Mar 2027',
          ],
        }
      : { kind: j.fileMime.startsWith('image/') ? 'image' : 'pdf' },
    source: 'gemini',
  });
}

/** Acme's "Read recently", as the backend seed: the sample, a Zoom order form, and a scan that failed. */
function seed(companyId: string | null): MockJob[] {
  if (companyId !== 'c_acme') return [];
  const ago = (days: number) => new Date(Date.now() - days * DAY);
  const sample = newJob(
    { name: 'sample-contract.pdf', mime: 'application/pdf', size: 1290 },
    { isSample: true, at: ago(1) },
  );
  const zoom = newJob(
    { name: 'Zoom order form.pdf', mime: 'application/pdf', size: 1104 },
    { at: ago(3) },
  );
  const scan = newJob(
    { name: 'Miro renewal scan.png', mime: 'image/png', size: 70 },
    { outcome: 'FAILED', pages: 1, at: ago(6) },
  );
  for (const j of [sample, zoom]) finish(companyId, j);
  Object.assign(scan, { status: 'FAILED', stage: 'OCR', page: 1, error: scan.failure });
  return [sample, zoom, scan];
}

export const resetContractReaderMock = () => {
  store.clear();
  seq = 0;
};

/* ---------- what the handlers call ---------- */

const ACCEPTED: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

/** The type the backend would find in the bytes; the mock goes by the name. Null when not accepted. */
export function mimeOf(name: string): string | null {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return ACCEPTED[ext] ?? null;
}

export function startJobMock(
  companyId: string | null,
  file: { name: string; size: number; mime: string },
  failing: boolean,
): string {
  const scan = file.mime.startsWith('image/') && /scan/i.test(file.name);
  const j = newJob(file, {
    outcome: failing || scan ? 'FAILED' : 'DONE',
    pages: file.mime.startsWith('image/') ? 1 : 3,
  });
  jobsOf(companyId).unshift(j);
  return j.id;
}

export function startSampleMock(companyId: string | null, failing: boolean): string {
  const j = newJob(
    { name: 'sample-contract.pdf', mime: 'application/pdf', size: 1290 },
    {
      isSample: true,
      outcome: failing ? 'FAILED' : 'DONE',
      failure: "We couldn't read this scanned PDF. Try a sharper scan, or enter the terms by hand.",
    },
  );
  jobsOf(companyId).unshift(j);
  return j.id;
}

const strip = ({ outcome: _o, result: _r, failure: _f, ...job }: MockJob): ExtractJob => job;

/** GET /extract/:jobId: one step further each time. */
export function pollJobMock(companyId: string | null, id: string): ExtractJob | null {
  const j = jobsOf(companyId).find((x) => x.id === id);
  if (!j) return null;
  advance(companyId, j);
  return strip(j);
}

export function recentReadsMock(
  companyId: string | null,
  limit: number,
): { items: ExtractJobSummary[]; nextCursor: string | null } {
  const all = [...jobsOf(companyId)].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const items = all.slice(0, limit).map((j) => ({
    id: j.id,
    fileName: j.fileName,
    status: j.status,
    appName: j.match.subscription?.name ?? j.fields?.app.value ?? null,
    contractId: j.contractId,
    createdAt: j.createdAt,
  }));
  return { items, nextCursor: all.length > limit ? 'mock-next' : null };
}

export function jobFileMock(
  companyId: string | null,
  id: string,
): { mime: string; name: string } | null {
  const j = jobsOf(companyId).find((x) => x.id === id);
  return j ? { mime: j.fileMime, name: j.fileName } : null;
}

export type SaveOutcome =
  | { ok: true; contract: ContractListItem }
  | { ok: false; status: 404 | 409 | 422 | 400; code: string; message: string };

/** POST /api/contracts with a jobId, with the backend's rules: found, finished, not saved yet, a real subscription. */
export function saveFromJobMock(companyId: string | null, body: SaveFromJob): SaveOutcome {
  const j = jobsOf(companyId).find((x) => x.id === body.jobId);
  if (!j)
    return { ok: false, status: 404, code: 'NOT_FOUND', message: "We couldn't find that reading" };
  if (j.contractId)
    return {
      ok: false,
      status: 409,
      code: 'JOB_ALREADY_SAVED',
      message: 'This contract was already saved',
    };
  if (j.status !== 'DONE') {
    return {
      ok: false,
      status: 422,
      code: 'JOB_NOT_DONE',
      message: 'This file is still being read. Wait for it to finish.',
    };
  }
  const sub = subscriptionsFor(companyId).find((s) => s.id === body.subscriptionId);
  if (!sub) return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Subscription not found' };
  const f = body.fields;
  if (f.endDate <= f.startDate) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'End date must be after the start date',
    };
  }
  const contract = createFromJobMock(companyId, {
    appId: sub.id,
    appName: sub.name,
    vendorName: f.vendorName,
    startDate: f.startDate,
    endDate: f.endDate,
    noticeDays: f.noticeDays,
    value: Math.round(f.pricePerSeat * f.seats * 100) / 100,
    autoRenew: f.autoRenew,
    fileName: j.fileName,
  });
  j.contractId = contract.id;
  return { ok: true, contract };
}

/** For tests: the fields of a finished job. */
export const sampleValue = <K extends FieldKey>(key: K) => SAMPLE_FIELDS[key].value;
