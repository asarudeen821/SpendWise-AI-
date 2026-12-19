import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';
import type { Role } from './Membership';

export interface IInvite {
  _id: string;
  merchantId: string;
  email: string;
  role: Role;
  tokenHash: string;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED';
  invitedBy: string | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type Invite = HydratedDocument<IInvite>;

const schema = createSchema<IInvite>(
  {
    merchantId: { type: String, required: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    role: { type: String, required: true },
    tokenHash: { type: String, required: true, select: false },
    status: { type: String, enum: ['PENDING', 'ACCEPTED', 'REVOKED'], required: true, default: 'PENDING' },
    invitedBy: { type: String, default: null },
    expiresAt: { type: Date, required: true },
  },
  { collection: 'invites' },
);

export const Invite = getOrCreateModel<IInvite>('Invite', schema);
