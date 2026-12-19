import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const SNAPSHOT_KEYS = [
  'SPEND',
  'SEATS',
  'SEATS_ACTIVE',
  'SEATS_UNUSED',
  'SEATS_NEW',
  'RENEWALS_DUE',
  'RENEWALS_ON_TIME',
] as const;
export type SnapshotKey = (typeof SNAPSHOT_KEYS)[number];

export interface IMetricSnapshot {
  _id: string;
  merchantId: string;
  date: string;
  departmentId: string | null;
  key: SnapshotKey;
  value: number;
  createdAt: Date;
  updatedAt: Date;
}

export type MetricSnapshot = HydratedDocument<IMetricSnapshot>;

const schema = createSchema<IMetricSnapshot>(
  {
    merchantId: { type: String, required: true },
    date: { type: String, required: true },
    departmentId: { type: String, default: null },
    key: { type: String, enum: SNAPSHOT_KEYS, required: true },
    value: { type: Number, required: true },
  },
  { collection: 'metric_snapshots' },
);

schema.index({ merchantId: 1, date: 1, departmentId: 1, key: 1 }, { unique: true });

export const MetricSnapshot = getOrCreateModel<IMetricSnapshot>('MetricSnapshot', schema);
