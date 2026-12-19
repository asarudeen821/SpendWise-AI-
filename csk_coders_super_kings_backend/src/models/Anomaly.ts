import { Schema, type HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const ANOMALY_TYPES = ['PRICE_TREND', 'SPEND_ANOMALY', 'CONTRACT_MISMATCH', 'SHADOW_SPEND'] as const;
export type AnomalyType = (typeof ANOMALY_TYPES)[number];
export const ANOMALY_STATUSES = ['OPEN', 'CHECKED'] as const;
export type AnomalyStatus = (typeof ANOMALY_STATUSES)[number];

export interface IAnomaly {
  _id: string;
  merchantId: string;
  type: AnomalyType;
  fingerprint: string;
  appId: string | null;
  applicationId: string | null;
  vendorId: string | null;
  subject: string;
  noticed: string;
  change: string;
  changePct: number | null;
  amount: number | null;
  details: Record<string, unknown> | null;
  status: AnomalyStatus;
  checkedAt: Date | null;
  checkedBy: string | null;
  detectedAt: Date;
  lastSeenAt: Date;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Anomaly = HydratedDocument<IAnomaly>;

const schema = createSchema<IAnomaly>(
  {
    merchantId: { type: String, required: true },
    type: { type: String, enum: ANOMALY_TYPES, required: true },
    fingerprint: { type: String, required: true },
    appId: { type: String, default: null },
    applicationId: { type: String, default: null },
    vendorId: { type: String, default: null },
    subject: { type: String, required: true },
    noticed: { type: String, required: true },
    change: { type: String, required: true },
    changePct: { type: Number, default: null },
    amount: { type: Number, default: null },
    details: { type: Schema.Types.Mixed, default: null },
    status: { type: String, enum: ANOMALY_STATUSES, required: true, default: 'OPEN' },
    checkedAt: { type: Date, default: null },
    checkedBy: { type: String, default: null },
    detectedAt: { type: Date, required: true, default: () => new Date() },
    lastSeenAt: { type: Date, required: true, default: () => new Date() },
    resolvedAt: { type: Date, default: null },
  },
  { collection: 'anomalies' },
);

schema.index({ merchantId: 1, fingerprint: 1 }, { unique: true });

export const Anomaly = getOrCreateModel<IAnomaly>('Anomaly', schema);
