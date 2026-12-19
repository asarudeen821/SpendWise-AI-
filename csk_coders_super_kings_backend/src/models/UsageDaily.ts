import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IUsageDaily {
  _id: string;
  merchantId: string;
  day: string;
  appId: string;
  departmentId: string | null;
  activeSeats: number;
}

export type UsageDaily = HydratedDocument<IUsageDaily>;

const schema = createSchema<IUsageDaily>(
  {
    merchantId: { type: String, required: true },
    day: { type: String, required: true },
    appId: { type: String, required: true },
    departmentId: { type: String, default: null },
    activeSeats: { type: Number, required: true, default: 0 },
  },
  { collection: 'usage_daily', timestamps: false },
);

schema.index({ merchantId: 1, day: 1 });
schema.index({ merchantId: 1, departmentId: 1, day: 1 });

export const UsageDaily = getOrCreateModel<IUsageDaily>('UsageDaily', schema);

export interface IUsageViewState {
  _id: string;
  asOf: string;
  refreshedAt: Date;
}

export type UsageViewState = HydratedDocument<IUsageViewState>;

const stateSchema = createSchema<IUsageViewState>(
  {
    asOf: { type: String, required: true },
    refreshedAt: { type: Date, required: true },
  },
  { collection: 'usage_view_state', timestamps: false },
);

export const UsageViewState = getOrCreateModel<IUsageViewState>('UsageViewState', stateSchema);
