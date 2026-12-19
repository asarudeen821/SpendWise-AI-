import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IVendorInvoice {
  _id: string;
  merchantId: string;
  vendorId: string | null;
  appId: string | null;
  reference: string | null;
  periodStart: string;
  billedOn: string;
  amount: number;
  seats: number | null;
  pricePerSeat: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export type VendorInvoice = HydratedDocument<IVendorInvoice>;

const schema = createSchema<IVendorInvoice>(
  {
    merchantId: { type: String, required: true, index: true },
    vendorId: { type: String, default: null },
    appId: { type: String, default: null },
    reference: { type: String, default: null },
    periodStart: { type: String, required: true },
    billedOn: { type: String, required: true },
    amount: { type: Number, required: true, default: 0 },
    seats: { type: Number, default: null },
    pricePerSeat: { type: Number, default: null },
  },
  { collection: 'vendor_invoices' },
);

export const VendorInvoice = getOrCreateModel<IVendorInvoice>('VendorInvoice', schema);
