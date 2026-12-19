import { Schema, type HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const IMPORT_KINDS = ['subscriptions', 'licences', 'people', 'invoices'] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export interface IImportBatch {
  _id: string;
  merchantId: string;
  kind: ImportKind;
  status: 'PREVIEW' | 'BLOCKED' | 'COMMITTED';
  fileName: string;
  sourceKey: string | null;
  rowsRead: number;
  goodRows: number;
  unmatchedEmails: number;
  duplicateRows: number;
  summary: Record<string, unknown>;
  rows: Record<string, unknown>[];
  createdBy: string | null;
  committedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ImportBatch = HydratedDocument<IImportBatch>;

const schema = createSchema<IImportBatch>(
  {
    merchantId: { type: String, required: true, index: true },
    kind: { type: String, enum: IMPORT_KINDS, required: true },
    status: { type: String, enum: ['PREVIEW', 'BLOCKED', 'COMMITTED'], required: true, default: 'PREVIEW' },
    fileName: { type: String, required: true },
    sourceKey: { type: String, default: null },
    rowsRead: { type: Number, required: true, default: 0 },
    goodRows: { type: Number, required: true, default: 0 },
    unmatchedEmails: { type: Number, required: true, default: 0 },
    duplicateRows: { type: Number, required: true, default: 0 },
    summary: { type: Schema.Types.Mixed, required: true, default: {} },
    rows: { type: [Schema.Types.Mixed] as never, required: true, default: [] },
    createdBy: { type: String, default: null },
    committedAt: { type: Date, default: null },
  },
  { collection: 'import_batches' },
);

export const ImportBatch = getOrCreateModel<IImportBatch>('ImportBatch', schema);
