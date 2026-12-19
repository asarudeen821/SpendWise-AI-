import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const DISCOVERY_SOURCES = ['SSO', 'CARD', 'EXPENSE', 'BROWSER'] as const;
export type DiscoverySource = (typeof DISCOVERY_SOURCES)[number];

export interface IDiscoveryEvent {
  _id: string;
  merchantId: string;
  source: DiscoverySource;
  provider: string | null;
  rawName: string;
  employeeEmail: string | null;
  amount: number | null;
  occurredAt: Date;
  externalRef: string;
  applicationId: string | null;
  matchedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type DiscoveryEvent = HydratedDocument<IDiscoveryEvent>;

const schema = createSchema<IDiscoveryEvent>(
  {
    merchantId: { type: String, required: true },
    source: { type: String, enum: DISCOVERY_SOURCES, required: true },
    provider: { type: String, default: null },
    rawName: { type: String, required: true },
    employeeEmail: { type: String, default: null },
    amount: { type: Number, default: null },
    occurredAt: { type: Date, required: true },
    externalRef: { type: String, required: true },
    applicationId: { type: String, default: null },
    matchedAt: { type: Date, default: null },
  },
  { collection: 'discovery_events' },
);

schema.index({ merchantId: 1, source: 1, externalRef: 1 }, { unique: true });

export const DiscoveryEvent = getOrCreateModel<IDiscoveryEvent>('DiscoveryEvent', schema);
