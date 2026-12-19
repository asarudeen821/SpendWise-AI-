import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IRenewalQuote {
  _id: string;
  merchantId: string;
  appId: string;
  vendorId: string | null;
  reference: string | null;
  quotedAmount: number;
  quotedOn: string;
  createdAt: Date;
  updatedAt: Date;
}

export type RenewalQuote = HydratedDocument<IRenewalQuote>;

const schema = createSchema<IRenewalQuote>(
  {
    merchantId: { type: String, required: true, index: true },
    appId: { type: String, required: true },
    vendorId: { type: String, default: null },
    reference: { type: String, default: null },
    quotedAmount: { type: Number, required: true, default: 0 },
    quotedOn: { type: String, required: true },
  },
  { collection: 'renewal_quotes' },
);

export const RenewalQuote = getOrCreateModel<IRenewalQuote>('RenewalQuote', schema);
