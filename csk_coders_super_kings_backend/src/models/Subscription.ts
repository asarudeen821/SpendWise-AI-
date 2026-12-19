import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const BILLING_CYCLES = ['MONTHLY', 'YEARLY'] as const;
export const SUBSCRIPTION_STATUSES = ['ACTIVE', 'CANCELLING', 'CANCELLED', 'NOT_APPROVED'] as const;
export const SUBSCRIPTION_SOURCES = ['MANUAL', 'IMPORT', 'INTEGRATION'] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
export type SubscriptionSource = (typeof SUBSCRIPTION_SOURCES)[number];

export interface ISubscription {
  _id: string;
  merchantId: string;
  appId: string;
  vendorId: string | null;
  plan: string;
  seatsPaid: number;
  pricePerSeat: number;
  billingCycle: BillingCycle;
  yearlyCost: number;
  renewalDate: string | null;
  noticeDays: number;
  ownerUserId: string | null;
  departmentId: string | null;
  status: SubscriptionStatus;
  source: SubscriptionSource;
  createdBy: string | null;
  boughtThrough: string | null;
  poNumber: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Subscription = HydratedDocument<ISubscription>;

const schema = createSchema<ISubscription>(
  {
    merchantId: { type: String, required: true, index: true },
    appId: { type: String, required: true, index: true },
    vendorId: { type: String, default: null },
    plan: { type: String, required: true, default: 'Standard' },
    seatsPaid: { type: Number, required: true, default: 0 },
    pricePerSeat: { type: Number, required: true, default: 0 },
    billingCycle: { type: String, enum: BILLING_CYCLES, required: true, default: 'YEARLY' },
    yearlyCost: { type: Number, required: true, default: 0 },
    renewalDate: { type: String, default: null },
    noticeDays: { type: Number, required: true, default: 30, min: 0, max: 365 },
    ownerUserId: { type: String, default: null },
    departmentId: { type: String, default: null },
    status: { type: String, enum: SUBSCRIPTION_STATUSES, required: true, default: 'ACTIVE' },
    source: { type: String, enum: SUBSCRIPTION_SOURCES, required: true, default: 'MANUAL' },
    createdBy: { type: String, default: null },
    boughtThrough: { type: String, default: null },
    poNumber: { type: String, default: null },
  },
  { collection: 'subscriptions' },
);

export const Subscription = getOrCreateModel<ISubscription>('Subscription', schema);
