import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const RENEWAL_CHOICES = ['RENEW', 'CHANGE', 'CANCEL'] as const;
export type RenewalChoice = (typeof RENEWAL_CHOICES)[number];

export interface IRenewalDecision {
  _id: string;
  merchantId: string;
  appId: string | null;
  contractId: string | null;
  renewalDate: string;
  choice: RenewalChoice;
  seats: number | null;
  note: string | null;
  recommendationId: string | null;
  approvalId: string | null;
  decidedBy: string | null;
  decidedAt: Date;
}

export type RenewalDecision = HydratedDocument<IRenewalDecision>;

const schema = createSchema<IRenewalDecision>(
  {
    merchantId: { type: String, required: true, index: true },
    appId: { type: String, default: null },
    contractId: { type: String, default: null },
    renewalDate: { type: String, required: true },
    choice: { type: String, enum: RENEWAL_CHOICES, required: true },
    seats: { type: Number, default: null },
    note: { type: String, default: null },
    recommendationId: { type: String, default: null },
    approvalId: { type: String, default: null },
    decidedBy: { type: String, default: null },
    decidedAt: { type: Date, required: true, default: () => new Date() },
  },
  { collection: 'renewal_decisions', timestamps: false },
);

schema.index(
  { merchantId: 1, appId: 1, renewalDate: 1 },
  { unique: true, partialFilterExpression: { appId: { $type: 'string' } } },
);
schema.index(
  { merchantId: 1, contractId: 1, renewalDate: 1 },
  { unique: true, partialFilterExpression: { contractId: { $type: 'string' } } },
);

export const RenewalDecision = getOrCreateModel<IRenewalDecision>('RenewalDecision', schema);
