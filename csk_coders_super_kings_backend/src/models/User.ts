import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IUser {
  _id: string;
  email: string;
  name: string;
  passwordHash: string | null;
  totpSecret: string | null;
  twoFactorOn: boolean;
  totpLastStep: number | null;
  failedLogins: number;
  lockedUntil: Date | null;
  lastMerchantId: string | null;
  avatarUrl: string | null;
  avatarColor: string | null;
  avatarKind: 'PHOTO' | 'INITIALS';
  avatarInitials: string | null;
  jobTitle: string | null;
  phone: string | null;
  language: string;
  isPlatformAdmin: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type User = HydratedDocument<IUser>;

const schema = createSchema<IUser>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    name: { type: String, required: true },
    passwordHash: { type: String, default: null, select: false },
    totpSecret: { type: String, default: null, select: false },
    twoFactorOn: { type: Boolean, required: true, default: false },
    totpLastStep: { type: Number, default: null },
    failedLogins: { type: Number, required: true, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastMerchantId: { type: String, default: null },
    avatarUrl: { type: String, default: null },
    avatarColor: { type: String, default: null },
    avatarKind: { type: String, enum: ['PHOTO', 'INITIALS'], required: true, default: 'INITIALS' },
    avatarInitials: { type: String, default: null },
    jobTitle: { type: String, default: null },
    phone: { type: String, default: null },
    language: { type: String, required: true, default: 'en' },
    isPlatformAdmin: { type: Boolean, required: true, default: false },
    isActive: { type: Boolean, required: true, default: true },
  },
  { collection: 'users' },
);

export const User = getOrCreateModel<IUser>('User', schema);
