import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface AccountManager {
  name: string;
  email: string | null;
  phone: string | null;
}

const SUFFIXES = /\b(inc|incorporated|ltd|limited|llc|plc|corp|corporation|co|gmbh|pvt|private)\b/g;

/** "Microsoft, Inc." and "microsoft" are the same vendor: lower case, no punctuation or company suffix. */
export function normaliseVendorName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(SUFFIXES, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface IVendor {
  _id: string;
  merchantId: string;
  name: string;
  normalisedName: string | null;
  category: string | null;
  contactEmail: string | null;
  website: string | null;
  accountManager: AccountManager | null;
  notes: string | null;
  mergedIntoId: string | null;
  annualSpend: number;
  createdAt: Date;
  updatedAt: Date;
}

export type Vendor = HydratedDocument<IVendor>;

const schema = createSchema<IVendor>(
  {
    merchantId: { type: String, required: true },
    name: { type: String, required: true },
    normalisedName: { type: String, default: null },
    category: { type: String, default: null },
    contactEmail: { type: String, default: null },
    website: { type: String, default: null },
    accountManager: { type: { name: String, email: String, phone: String, _id: false } as never, default: null },
    notes: { type: String, default: null },
    mergedIntoId: { type: String, default: null },
    annualSpend: { type: Number, required: true, default: 0 },
  },
  { collection: 'vendors' },
);

schema.index({ merchantId: 1, name: 1 }, { unique: true });

schema.pre('save', function () {
  this.normalisedName = normaliseVendorName(this.name);
});

schema.pre('insertMany', function (docs: IVendor[]) {
  for (const d of docs) {
    d.normalisedName = normaliseVendorName(d.name);
  }
});

export const Vendor = getOrCreateModel<IVendor>('Vendor', schema);
