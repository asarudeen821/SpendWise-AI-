import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IApp {
  _id: string;
  merchantId: string;
  vendorId: string | null;
  applicationId: string | null;
  ownerUserId: string | null;
  name: string;
  category: string | null;
  status: 'ACTIVE' | 'TRIAL' | 'RETIRED';
  annualCost: number;
  seatsPurchased: number;
  seatsUsed: number;
  renewalDate: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type App = HydratedDocument<IApp>;

const schema = createSchema<IApp>(
  {
    merchantId: { type: String, required: true },
    vendorId: { type: String, default: null },
    applicationId: { type: String, default: null },
    ownerUserId: { type: String, default: null },
    name: { type: String, required: true },
    category: { type: String, default: null },
    status: { type: String, enum: ['ACTIVE', 'TRIAL', 'RETIRED'], required: true, default: 'ACTIVE' },
    annualCost: { type: Number, required: true, default: 0 },
    seatsPurchased: { type: Number, required: true, default: 0 },
    seatsUsed: { type: Number, required: true, default: 0 },
    renewalDate: { type: String, default: null },
  },
  { collection: 'apps' },
);

schema.index({ merchantId: 1, name: 1 }, { unique: true });

export const App = getOrCreateModel<IApp>('App', schema);
