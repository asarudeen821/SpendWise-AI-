import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const ROLES = ['OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER'] as const;
export type Role = (typeof ROLES)[number];

export interface IMembership {
  _id: string;
  userId: string;
  merchantId: string;
  role: Role;
  lastOpenedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Membership = HydratedDocument<IMembership>;

const schema = createSchema<IMembership>(
  {
    userId: { type: String, required: true },
    merchantId: { type: String, required: true },
    role: { type: String, enum: ROLES, required: true },
    lastOpenedAt: { type: Date, default: null },
  },
  { collection: 'memberships' },
);

schema.index({ userId: 1, merchantId: 1 }, { unique: true });
schema.index({ merchantId: 1 });

export const Membership = getOrCreateModel<IMembership>('Membership', schema);
