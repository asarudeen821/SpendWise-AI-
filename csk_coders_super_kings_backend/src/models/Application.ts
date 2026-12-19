import { Schema, type HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const APPLICATION_STATUSES = ['APPROVED', 'NOT_APPROVED', 'UNDER_REVIEW', 'BLOCKED'] as const;
export const FOUND_BY = ['PROCUREMENT', 'SSO', 'CARD', 'BROWSER'] as const;
export const FLAG_ACTIONS = ['BLOCK', 'REPLACE'] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export type FoundBy = (typeof FOUND_BY)[number];
export type FlagAction = (typeof FLAG_ACTIONS)[number];

export interface LastDecision {
  action: 'approve' | 'flag' | 'ask-owner';
  prevStatus: ApplicationStatus;
  prevOwnerUserId?: string | null;
  prevFoundBy?: FoundBy[];
  prevReviewRequestedAt?: string | null;
  subscriptionId?: string;
  savingId?: string;
  by: string;
  at: string;
}

export interface IApplication {
  _id: string;
  merchantId: string;
  name: string;
  normalisedName: string;
  category: string | null;
  foundBy: FoundBy[];
  firstSeenAt: Date;
  users30d: number;
  outsideSpend: number;
  status: ApplicationStatus;
  overlapsApplicationId: string | null;
  requestedByEmployeeId: string | null;
  reviewRequestedAt: Date | null;
  reviewOwnerUserId: string | null;
  flagAction: FlagAction | null;
  replacedByApplicationId: string | null;
  lastDecision: LastDecision | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Application = HydratedDocument<IApplication>;

const schema = createSchema<IApplication>(
  {
    merchantId: { type: String, required: true },
    name: { type: String, required: true },
    normalisedName: { type: String, required: true },
    category: { type: String, default: null },
    foundBy: { type: [String], required: true, default: [] },
    firstSeenAt: { type: Date, required: true, default: () => new Date() },
    users30d: { type: Number, required: true, default: 0 },
    outsideSpend: { type: Number, required: true, default: 0 },
    status: { type: String, enum: APPLICATION_STATUSES, required: true, default: 'NOT_APPROVED' },
    overlapsApplicationId: { type: String, default: null },
    requestedByEmployeeId: { type: String, default: null },
    reviewRequestedAt: { type: Date, default: null },
    reviewOwnerUserId: { type: String, default: null },
    flagAction: { type: String, enum: [...FLAG_ACTIONS, null], default: null },
    replacedByApplicationId: { type: String, default: null },
    lastDecision: { type: Schema.Types.Mixed, default: null },
  },
  { collection: 'applications' },
);

schema.index({ merchantId: 1, normalisedName: 1 }, { unique: true });
schema.index({ merchantId: 1, status: 1 });

export const Application = getOrCreateModel<IApplication>('Application', schema);
