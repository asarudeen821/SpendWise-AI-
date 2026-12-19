import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IEncryptionSession {
  _id: string;
  userId: string | null;
  merchantId: string | null;
  keyId: string;
  clientPublicKey: string;
  algorithm: string;
  keyVersion: number;
  status: 'ACTIVE' | 'REVOKED';
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type EncryptionSession = HydratedDocument<IEncryptionSession>;

const schema = createSchema<IEncryptionSession>(
  {
    userId: { type: String, default: null, index: true },
    merchantId: { type: String, default: null },
    keyId: { type: String, required: true },
    clientPublicKey: { type: String, required: true },
    algorithm: { type: String, required: true, default: 'AES-256-GCM' },
    keyVersion: { type: Number, required: true, default: 1 },
    status: { type: String, enum: ['ACTIVE', 'REVOKED'], required: true, default: 'ACTIVE' },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { collection: 'encryption_sessions' },
);

export const EncryptionSession = getOrCreateModel<IEncryptionSession>('EncryptionSession', schema);
