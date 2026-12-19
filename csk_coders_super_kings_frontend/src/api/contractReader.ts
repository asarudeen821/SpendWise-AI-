import { api, apiBlob } from './api';
import type { ContractListItem } from './contracts';

/*
 * Read a contract with AI. Shapes are the backend's (services/contracts/extract.service.ts and
 * services/contracts/extractTerms.ts); the MSW mock returns exactly these.
 */

export type ExtractStatus = 'QUEUED' | 'READING' | 'DONE' | 'FAILED';
export type ExtractStage =
  'UPLOADED' | 'READING_TEXT' | 'OCR' | 'FINDING_TERMS' | 'MATCHING' | 'DONE';

export const FIELD_KEYS = [
  'vendor',
  'app',
  'startDate',
  'endDate',
  'renewalDate',
  'noticeDays',
  'pricePerSeat',
  'currency',
  'seats',
  'autoRenew',
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

export interface FoundField<T> {
  value: T | null;
  /** 0..1 */
  confidence: number;
  /** CHECK when the confidence is under 0.7 or nothing was found. */
  flag: 'HIGH' | 'CHECK';
  /** Up to 160 characters of the document around the value. */
  quote: string | null;
  /** 1-based. */
  page: number | null;
}

export interface FoundFields {
  vendor: FoundField<string>;
  app: FoundField<string>;
  startDate: FoundField<string>;
  endDate: FoundField<string>;
  renewalDate: FoundField<string>;
  noticeDays: FoundField<number>;
  pricePerSeat: FoundField<number>;
  currency: FoundField<string>;
  seats: FoundField<number>;
  autoRenew: FoundField<boolean>;
}

export interface JobMatch {
  vendor: { id: string; name: string } | null;
  subscription: { id: string; appId: string; name: string } | null;
}

export type JobPreview = { kind: 'pdf' | 'image' } | { kind: 'text'; pages: string[] };

export interface ExtractJob {
  id: string;
  status: ExtractStatus;
  stage: ExtractStage | null;
  page: number | null;
  pages: number | null;
  fileName: string;
  fileMime: string;
  sizeBytes: number;
  isSample: boolean;
  fields: FoundFields | null;
  match: JobMatch;
  preview: JobPreview | null;
  source: 'gemini' | 'groq' | 'rules' | null;
  /** Plain English, shown as it is. */
  error: string | null;
  /** Set once a contract was saved from this reading. */
  contractId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExtractJobSummary {
  id: string;
  fileName: string;
  status: ExtractStatus;
  appName: string | null;
  contractId: string | null;
  createdAt: string;
}

export interface RecentReads {
  items: ExtractJobSummary[];
  nextCursor: string | null;
}

/** POST /api/contracts from a reading, after a person checked the fields. */
export interface SaveFromJob {
  jobId: string;
  subscriptionId: string;
  fields: {
    vendorName: string;
    startDate: string;
    endDate: string;
    renewalDate?: string | null;
    noticeDays: number;
    pricePerSeat: number;
    seats: number;
    autoRenew: boolean;
    reference?: string | null;
  };
}

/** Send a PDF, Word file, PNG or JPG to be read. Answers 202 { jobId }. */
export function startExtract(file: File) {
  const form = new FormData();
  form.append('file', file);
  return api<{ jobId: string }>('/contracts/extract', { method: 'POST', body: form });
}

/** Read the bundled sample (Adobe Creative Cloud). */
export const startSample = () =>
  api<{ jobId: string }>('/contracts/extract/sample', { method: 'POST' });

export const getExtractJob = (jobId: string) =>
  api<ExtractJob>(`/contracts/extract/${encodeURIComponent(jobId)}`);

/** "Read recently": the last few readings, newest first. */
export const getRecentReads = (limit = 5) => api<RecentReads>(`/contracts/extract?limit=${limit}`);

/** The uploaded file, for the preview. */
export const getExtractFile = (jobId: string) =>
  apiBlob(`/contracts/extract/${encodeURIComponent(jobId)}/file`);

export const saveFromJob = (body: SaveFromJob) =>
  api<ContractListItem>('/contracts', { method: 'POST', body });
