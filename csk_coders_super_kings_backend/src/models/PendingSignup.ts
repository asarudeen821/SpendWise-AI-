import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IPendingSignup {
  _id: string;
  name: string;
  email: string;
  passwordHash: string | null;
  companyName: string;
  companySize: string | null;
  country: string;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

export type PendingSignup = HydratedDocument<IPendingSignup>;

const schema = createSchema<IPendingSignup>(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, index: true },
    passwordHash: { type: String, default: null },
    companyName: { type: String, required: true },
    companySize: { type: String, default: null },
    country: { type: String, required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { collection: 'pending_signups', timestamps: { createdAt: true, updatedAt: false } },
);

export const PendingSignup = getOrCreateModel<IPendingSignup>('PendingSignup', schema);
