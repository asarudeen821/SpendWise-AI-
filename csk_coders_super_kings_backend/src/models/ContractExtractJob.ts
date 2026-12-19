import { Schema, type HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const EXTRACT_STATUSES = ['QUEUED', 'READING', 'DONE', 'FAILED'] as const;
export type ExtractStatus = (typeof EXTRACT_STATUSES)[number];

export const EXTRACT_STAGES = ['UPLOADED', 'READING_TEXT', 'OCR', 'FINDING_TERMS', 'MATCHING', 'DONE'] as const;
export type ExtractStage = (typeof EXTRACT_STAGES)[number];

export interface IContractExtractJob {
  _id: string;
  merchantId: string;
  createdBy: string | null;
  fileName: string;
  fileMime: string;
  sizeBytes: number;
  fileData: Buffer;
  isSample: boolean;
  status: ExtractStatus;
  stage: ExtractStage | null;
  page: number | null;
  pages: number | null;
  fields: unknown;
  match: unknown;
  preview: unknown;
  source: string | null;
  error: string | null;
  contractId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ContractExtractJob = HydratedDocument<IContractExtractJob>;

const schema = createSchema<IContractExtractJob>(
  {
    merchantId: { type: String, required: true, index: true },
    createdBy: { type: String, default: null },
    fileName: { type: String, required: true },
    fileMime: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    fileData: { type: Buffer, required: true, select: false },
    isSample: { type: Boolean, required: true, default: false },
    status: { type: String, enum: EXTRACT_STATUSES, required: true, default: 'QUEUED' },
    stage: { type: String, default: null },
    page: { type: Number, default: null },
    pages: { type: Number, default: null },
    fields: { type: Schema.Types.Mixed, default: null },
    match: { type: Schema.Types.Mixed, default: null },
    preview: { type: Schema.Types.Mixed, default: null },
    source: { type: String, default: null },
    error: { type: String, default: null },
    contractId: { type: String, default: null },
  },
  { collection: 'contract_extract_jobs' },
);

export const ContractExtractJob = getOrCreateModel<IContractExtractJob>('ContractExtractJob', schema);
