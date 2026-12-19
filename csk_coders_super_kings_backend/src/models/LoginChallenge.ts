import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface ILoginChallenge {
  _id: string;
  userId: string;
  expiresAt: Date;
  usedAt: Date | null;
  attempts: number;
  remember: boolean;
  createdAt: Date;
}

export type LoginChallenge = HydratedDocument<ILoginChallenge>;

const schema = createSchema<ILoginChallenge>(
  {
    userId: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    attempts: { type: Number, required: true, default: 0 },
    remember: { type: Boolean, required: true, default: false },
  },
  { collection: 'login_challenges', timestamps: { createdAt: true, updatedAt: false } },
);

export const LoginChallenge = getOrCreateModel<ILoginChallenge>('LoginChallenge', schema);
