import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const INTEGRATION_STATUSES = ['CONNECTED', 'CSV', 'NEEDS_ATTENTION', 'OFF'] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

export interface IIntegration {
  _id: string;
  merchantId: string;
  key: string;
  status: IntegrationStatus;
  credentialsCiphertext: string | null;
  credentialsIv: string | null;
  credentialsAuthTag: string | null;
  lastSyncAt: Date | null;
  lastFileAt: Date | null;
  lastError: string | null;
  capabilities: string[];
  createdAt: Date;
  updatedAt: Date;
}

export type Integration = HydratedDocument<IIntegration>;

const schema = createSchema<IIntegration>(
  {
    merchantId: { type: String, required: true },
    key: { type: String, required: true },
    status: { type: String, enum: INTEGRATION_STATUSES, required: true, default: 'OFF' },
    credentialsCiphertext: { type: String, default: null, select: false },
    credentialsIv: { type: String, default: null, select: false },
    credentialsAuthTag: { type: String, default: null, select: false },
    lastSyncAt: { type: Date, default: null },
    lastFileAt: { type: Date, default: null },
    lastError: { type: String, default: null },
    capabilities: { type: [String], required: true, default: [] },
  },
  { collection: 'integrations' },
);

schema.index({ merchantId: 1, key: 1 }, { unique: true });

export const Integration = getOrCreateModel<IIntegration>('Integration', schema);
