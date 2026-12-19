import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const IDENTITY_PROVIDERS = ['google', 'microsoft'] as const;
export type IdentityProvider = (typeof IDENTITY_PROVIDERS)[number];

export interface IUserIdentity {
  _id: string;
  userId: string;
  provider: IdentityProvider;
  subject: string;
  email: string | null;
  createdAt: Date;
}

export type UserIdentity = HydratedDocument<IUserIdentity>;

const schema = createSchema<IUserIdentity>(
  {
    userId: { type: String, required: true },
    provider: { type: String, enum: IDENTITY_PROVIDERS, required: true },
    subject: { type: String, required: true },
    email: { type: String, default: null },
  },
  { collection: 'user_identities', timestamps: { createdAt: true, updatedAt: false } },
);

schema.index({ provider: 1, subject: 1 }, { unique: true });
schema.index({ userId: 1, provider: 1 }, { unique: true });

export const UserIdentity = getOrCreateModel<IUserIdentity>('UserIdentity', schema);
