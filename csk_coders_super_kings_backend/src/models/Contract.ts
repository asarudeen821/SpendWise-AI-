import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export type ExtractedBy = 'AI' | 'MANUAL';

export interface IContract {
  _id: string;
  merchantId: string;
  vendorId: string;
  appId: string | null;
  reference: string | null;
  startDate: string;
  endDate: string;
  renewalDate: string | null;
  noticeDays: number;
  value: number;
  autoRenew: boolean;
  fileKey: string | null;
  fileName: string | null;
  extractedBy: ExtractedBy;
  reviewClause: string | null;
  inApproval: boolean;
  source: string | null;
  createdBy: string | null;
  seats: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Contract = HydratedDocument<IContract>;

const schema = createSchema<IContract>(
  {
    merchantId: { type: String, required: true, index: true },
    vendorId: { type: String, required: true, index: true },
    appId: { type: String, default: null },
    reference: { type: String, default: null },
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    renewalDate: { type: String, default: null },
    noticeDays: { type: Number, required: true, default: 30 },
    value: { type: Number, required: true, default: 0 },
    autoRenew: { type: Boolean, required: true, default: false },
    fileKey: { type: String, default: null },
    fileName: { type: String, default: null },
    extractedBy: { type: String, enum: ['AI', 'MANUAL'], required: true, default: 'MANUAL' },
    reviewClause: { type: String, default: null },
    inApproval: { type: Boolean, required: true, default: false },
    source: { type: String, default: null },
    createdBy: { type: String, default: null },
    seats: { type: Number, default: null },
  },
  { collection: 'contracts' },
);

export const Contract = getOrCreateModel<IContract>('Contract', schema);
