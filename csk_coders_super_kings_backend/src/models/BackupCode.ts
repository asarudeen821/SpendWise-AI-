import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IBackupCode {
  _id: string;
  userId: string;
  codeHash: string;
  usedAt: Date | null;
  createdAt: Date;
}

export type BackupCode = HydratedDocument<IBackupCode>;

const schema = createSchema<IBackupCode>(
  {
    userId: { type: String, required: true, index: true },
    codeHash: { type: String, required: true },
    usedAt: { type: Date, default: null },
  },
  { collection: 'backup_codes', timestamps: { createdAt: true, updatedAt: false } },
);

export const BackupCode = getOrCreateModel<IBackupCode>('BackupCode', schema);
