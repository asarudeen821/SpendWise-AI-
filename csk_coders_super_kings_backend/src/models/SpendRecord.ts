import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface ISpendRecord {
  _id: string;
  merchantId: string;
  appId: string | null;
  vendorId: string | null;
  amount: number;
  periodStart: string;
  source: string | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type SpendRecord = HydratedDocument<ISpendRecord>;

const schema = createSchema<ISpendRecord>(
  {
    merchantId: { type: String, required: true },
    appId: { type: String, default: null },
    vendorId: { type: String, default: null },
    amount: { type: Number, required: true, default: 0 },
    periodStart: { type: String, required: true },
    source: { type: String, default: null },
    createdBy: { type: String, default: null },
  },
  { collection: 'spend_records' },
);

schema.index({ merchantId: 1, periodStart: 1 });

export const SpendRecord = getOrCreateModel<ISpendRecord>('SpendRecord', schema);
