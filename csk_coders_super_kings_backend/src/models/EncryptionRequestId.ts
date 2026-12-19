import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IEncryptionRequestId {
  _id: string;
  sessionId: string;
  requestId: string;
  expiresAt: Date;
}

export type EncryptionRequestId = HydratedDocument<IEncryptionRequestId>;

const schema = createSchema<IEncryptionRequestId>(
  {
    sessionId: { type: String, required: true },
    requestId: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { collection: 'encryption_request_ids', timestamps: false },
);

schema.index({ sessionId: 1, requestId: 1 }, { unique: true });
schema.index({ expiresAt: 1 });

export const EncryptionRequestId = getOrCreateModel<IEncryptionRequestId>('EncryptionRequestId', schema);
