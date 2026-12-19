import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';
import type { Role } from './Membership';

export const MERCHANT_PLANS = ['FREE', 'STARTER', 'GROWTH', 'ENTERPRISE'] as const;
export type MerchantPlan = (typeof MERCHANT_PLANS)[number];

export const NOTIFICATION_MODES = ['INSTANT', 'DAILY_9AM', 'IN_APP'] as const;
export type NotificationMode = (typeof NOTIFICATION_MODES)[number];

export interface ApprovalChainConfigItem {
  role: 'APP_OWNER' | 'FINANCE' | 'PROCUREMENT';
  on: boolean;
}

export interface RemovedMember {
  userId: string;
  role: Role;
  lastOpenedAt: string | null;
}

export interface IMerchant {
  _id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  currency: string;
  companySize: string | null;
  country: string | null;
  industry: string | null;
  employeeCount: number | null;
  fyStartMonth: number;
  onboardingCompletedAt: Date | null;
  onboardingStep: number;
  onboardingCompletedSteps: number[];
  brandColour: string;
  timeZone: string;
  paused: boolean;
  plan: MerchantPlan;
  approvalChain: ApprovalChainConfigItem[];
  notificationMode: NotificationMode;
  deletedAt: Date | null;
  removedMembers: RemovedMember[] | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Merchant = HydratedDocument<IMerchant>;

const schema = createSchema<IMerchant>(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    logoUrl: { type: String, default: null },
    currency: { type: String, required: true, default: 'INR' },
    companySize: { type: String, default: null },
    country: { type: String, default: null },
    industry: { type: String, default: null },
    employeeCount: { type: Number, default: null },
    fyStartMonth: { type: Number, required: true, default: 4, min: 1, max: 12 },
    onboardingCompletedAt: { type: Date, default: null },
    onboardingStep: { type: Number, required: true, default: 1 },
    onboardingCompletedSteps: { type: [Number], required: true, default: [] },
    brandColour: { type: String, required: true, default: '#4338CA' },
    timeZone: { type: String, required: true, default: 'Asia/Kolkata' },
    paused: { type: Boolean, required: true, default: false },
    plan: { type: String, enum: MERCHANT_PLANS, required: true, default: 'FREE' },
    approvalChain: {
      type: [{ role: String, on: Boolean, _id: false }],
      required: true,
      default: [
        { role: 'APP_OWNER', on: true },
        { role: 'FINANCE', on: true },
        { role: 'PROCUREMENT', on: false },
      ],
    },
    notificationMode: { type: String, enum: NOTIFICATION_MODES, required: true, default: 'INSTANT' },
    deletedAt: { type: Date, default: null },
    removedMembers: { type: [{ userId: String, role: String, lastOpenedAt: String, _id: false }], default: null },
  },
  { collection: 'merchants' },
);

export const Merchant = getOrCreateModel<IMerchant>('Merchant', schema);
