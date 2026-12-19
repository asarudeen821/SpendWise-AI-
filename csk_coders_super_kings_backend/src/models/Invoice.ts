import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IInvoice {
  _id: string;
  merchantId: string;
  invoiceNumber: string;
  vendorId: string | null;
  appId: string | null;
  invoiceDate: string;
  billingPeriod: string | null;
  amount: number;
  seatsBilled: number | null;
  fileName: string | null;
  fileMime: string | null;
  fileData: Buffer | null;
  source: string;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Invoice = HydratedDocument<IInvoice>;

const schema = createSchema<IInvoice>(
  {
    merchantId: { type: String, required: true, index: true },
    invoiceNumber: { type: String, required: true },
    vendorId: { type: String, default: null },
    appId: { type: String, default: null },
    invoiceDate: { type: String, required: true },
    billingPeriod: { type: String, default: null },
    amount: { type: Number, required: true },
    seatsBilled: { type: Number, default: null },
    fileName: { type: String, default: null },
    fileMime: { type: String, default: null },
    fileData: { type: Buffer, default: null, select: false },
    source: { type: String, required: true, default: 'MANUAL' },
    createdBy: { type: String, default: null },
  },
  { collection: 'invoices' },
);

export const Invoice = getOrCreateModel<IInvoice>('Invoice', schema);
