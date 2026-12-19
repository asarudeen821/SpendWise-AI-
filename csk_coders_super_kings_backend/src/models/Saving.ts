import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const SAVING_TYPES = ['UNUSED_SEATS', 'DUPLICATE_APP', 'RENEWAL_NEGOTIATION', 'DOWNGRADE_PLAN', 'CONSOLIDATE'] as const;
export const SAVING_STATUSES = ['OPEN', 'APPROVED', 'REJECTED', 'IMPLEMENTED'] as const;

export interface ISaving {
  _id: string;
  merchantId: string;
  appId: string | null;
  type: (typeof SAVING_TYPES)[number];
  title: string;
  amount: number;
  status: (typeof SAVING_STATUSES)[number];
  decidedBy: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  proofAttachedAt: Date | null;
  dismissedUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Saving = HydratedDocument<ISaving>;

const schema = createSchema<ISaving>(
  {
    merchantId: { type: String, required: true },
    appId: { type: String, default: null },
    type: { type: String, enum: SAVING_TYPES, required: true },
    title: { type: String, required: true },
    amount: { type: Number, required: true, default: 0 },
    status: { type: String, enum: SAVING_STATUSES, required: true, default: 'OPEN' },
    decidedBy: { type: String, default: null },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: null },
    proofAttachedAt: { type: Date, default: null },
    dismissedUntil: { type: Date, default: null },
  },
  { collection: 'savings' },
);

schema.index({ merchantId: 1, status: 1 });

export const Saving = getOrCreateModel<ISaving>('Saving', schema);
