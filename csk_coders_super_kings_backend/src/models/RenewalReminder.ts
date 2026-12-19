import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IRenewalReminder {
  _id: string;
  merchantId: string;
  appId: string | null;
  contractId: string | null;
  renewalDate: string;
  daysBefore: number;
  createdAt: Date;
}

export type RenewalReminder = HydratedDocument<IRenewalReminder>;

const schema = createSchema<IRenewalReminder>(
  {
    merchantId: { type: String, required: true },
    appId: { type: String, default: null },
    contractId: { type: String, default: null },
    renewalDate: { type: String, required: true },
    daysBefore: { type: Number, required: true },
  },
  { collection: 'renewal_reminders', timestamps: { createdAt: true, updatedAt: false } },
);

schema.index(
  { merchantId: 1, appId: 1, renewalDate: 1, daysBefore: 1 },
  { unique: true, partialFilterExpression: { appId: { $type: 'string' } } },
);
schema.index(
  { merchantId: 1, contractId: 1, renewalDate: 1, daysBefore: 1 },
  { unique: true, partialFilterExpression: { contractId: { $type: 'string' } } },
);

export const RenewalReminder = getOrCreateModel<IRenewalReminder>('RenewalReminder', schema);
