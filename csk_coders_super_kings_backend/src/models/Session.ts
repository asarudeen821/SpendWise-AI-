import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface ISession {
  _id: string;
  userId: string;
  refreshTokenHash: string;
  deviceLabel: string;
  ip: string | null;
  userAgent: string | null;
  city: string | null;
  trusted2faUntil: Date | null;
  remember: boolean;
  lastSeenAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Session = HydratedDocument<ISession>;

const schema = createSchema<ISession>(
  {
    userId: { type: String, required: true, index: true },
    refreshTokenHash: { type: String, required: true, unique: true },
    deviceLabel: { type: String, required: true, default: 'Unknown device' },
    ip: { type: String, default: null },
    userAgent: { type: String, default: null },
    city: { type: String, default: null },
    trusted2faUntil: { type: Date, default: null },
    remember: { type: Boolean, required: true, default: false },
    lastSeenAt: { type: Date, required: true, default: () => new Date() },
    revokedAt: { type: Date, default: null },
  },
  { collection: 'sessions' },
);

export const Session = getOrCreateModel<ISession>('Session', schema);
