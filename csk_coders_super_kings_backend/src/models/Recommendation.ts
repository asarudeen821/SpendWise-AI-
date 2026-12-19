import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const RECOMMENDATION_ACTIONS = ['REASSIGN', 'DOWNGRADE', 'CONSOLIDATE', 'CANCEL', 'REDUCE_QUANTITY', 'REVIEW_RENEWAL'] as const;
export type RecommendationAction = (typeof RECOMMENDATION_ACTIONS)[number];
export const RECOMMENDATION_STATUSES = ['OPEN', 'DISMISSED', 'IN_APPROVAL', 'APPROVED', 'DONE', 'REJECTED'] as const;
export type RecommendationStatus = (typeof RECOMMENDATION_STATUSES)[number];
export const CONFIDENCES = ['HIGH', 'MEDIUM', 'LOW'] as const;
export type Confidence = (typeof CONFIDENCES)[number];
export const SAVINGS_STAGES = ['IDENTIFIED', 'APPROVED', 'AVOIDED', 'REALISED'] as const;

export interface IRecommendation {
  _id: string;
  merchantId: string;
  appId: string | null;
  appLabel: string | null;
  rule: number;
  action: RecommendationAction;
  title: string;
  reason: string;
  evidence: string[];
  confidence: Confidence;
  yearlySaving: number;
  ownerUserId: string | null;
  status: RecommendationStatus;
  savingsStage: (typeof SAVINGS_STAGES)[number];
  dismissedUntil: Date | null;
  dismissedReason: string | null;
  basis: number | null;
  fingerprint: string;
  createdAt: Date;
  updatedAt: Date;
}

export type Recommendation = HydratedDocument<IRecommendation>;

const schema = createSchema<IRecommendation>(
  {
    merchantId: { type: String, required: true },
    appId: { type: String, default: null },
    appLabel: { type: String, default: null },
    rule: { type: Number, required: true },
    action: { type: String, enum: RECOMMENDATION_ACTIONS, required: true },
    title: { type: String, required: true },
    reason: { type: String, required: true },
    evidence: { type: [String], required: true, default: [] },
    confidence: { type: String, enum: CONFIDENCES, required: true, default: 'MEDIUM' },
    yearlySaving: { type: Number, required: true, default: 0 },
    ownerUserId: { type: String, default: null },
    status: { type: String, enum: RECOMMENDATION_STATUSES, required: true, default: 'OPEN' },
    savingsStage: { type: String, enum: SAVINGS_STAGES, required: true, default: 'IDENTIFIED' },
    dismissedUntil: { type: Date, default: null },
    dismissedReason: { type: String, default: null },
    basis: { type: Number, default: null },
    fingerprint: { type: String, required: true },
  },
  { collection: 'recommendations' },
);

schema.index({ merchantId: 1, fingerprint: 1 }, { unique: true });
schema.index({ merchantId: 1, status: 1 });

export const Recommendation = getOrCreateModel<IRecommendation>('Recommendation', schema);
