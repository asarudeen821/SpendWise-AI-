import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IUnmatchedAccount {
  _id: string;
  merchantId: string;
  source: string;
  email: string | null;
  name: string | null;
  team: string | null;
  emailKey: string;
  nameKey: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
  timesSeen: number;
}

export type UnmatchedAccount = HydratedDocument<IUnmatchedAccount>;

const schema = createSchema<IUnmatchedAccount>(
  {
    merchantId: { type: String, required: true },
    source: { type: String, required: true },
    email: { type: String, default: null },
    name: { type: String, default: null },
    team: { type: String, default: null },
    emailKey: { type: String, default: '' },
    nameKey: { type: String, default: '' },
    firstSeenAt: { type: Date, required: true, default: () => new Date() },
    lastSeenAt: { type: Date, required: true, default: () => new Date() },
    timesSeen: { type: Number, required: true, default: 1 },
  },
  { collection: 'unmatched_accounts', timestamps: false },
);

schema.pre('validate', function () {
  this.emailKey = (this.email ?? '').trim().toLowerCase();
  this.nameKey = (this.name ?? '').trim().toLowerCase();
});

schema.index({ merchantId: 1, source: 1, emailKey: 1, nameKey: 1 }, { unique: true });
schema.index({ merchantId: 1, lastSeenAt: -1 });

export const UnmatchedAccount = getOrCreateModel<IUnmatchedAccount>('UnmatchedAccount', schema);
