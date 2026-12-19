import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IConnector {
  _id: string;
  merchantId: string;
  provider: string;
  status: 'CONNECTED' | 'ERROR' | 'DISCONNECTED';
  tokenCiphertext: string;
  tokenIv: string;
  tokenAuthTag: string;
  lastSyncAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Connector = HydratedDocument<IConnector>;

const schema = createSchema<IConnector>(
  {
    merchantId: { type: String, required: true, index: true },
    provider: { type: String, required: true },
    status: { type: String, enum: ['CONNECTED', 'ERROR', 'DISCONNECTED'], required: true, default: 'CONNECTED' },
    tokenCiphertext: { type: String, required: true, select: false },
    tokenIv: { type: String, required: true, select: false },
    tokenAuthTag: { type: String, required: true, select: false },
    lastSyncAt: { type: Date, default: null },
  },
  { collection: 'connectors' },
);

export const Connector = getOrCreateModel<IConnector>('Connector', schema);
