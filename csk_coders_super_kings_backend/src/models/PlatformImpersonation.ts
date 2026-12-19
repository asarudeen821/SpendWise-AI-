import { Schema, type HydratedDocument } from 'mongoose';
import { getOrCreateModel } from './_helpers';

export interface IPlatformImpersonation {
  _id: string;
  jti: string;
  staffId: string;
  merchantId: string;
  expiresAt: Date;
  viewedLoggedAt: Date | null;
  createdAt: Date;
}

export type PlatformImpersonation = HydratedDocument<IPlatformImpersonation>;

const schema = new Schema<IPlatformImpersonation>(
  {
    _id: { type: String, required: true },
    staffId: { type: String, required: true },
    merchantId: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    viewedLoggedAt: { type: Date, default: null },
  },
  {
    collection: 'platform_impersonations',
    timestamps: { createdAt: true, updatedAt: false },
    id: false,
    toJSON: {
      virtuals: true,
      transform: (_doc: unknown, ret: Record<string, unknown>) => {
        ret.jti = ret._id;
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

schema
  .virtual('jti')
  .get(function (this: { _id: string }) {
    return this._id;
  })
  .set(function (this: { _id: string }, v: string) {
    this._id = v;
  });

schema.index({ staffId: 1, createdAt: 1 });

export const PlatformImpersonation = getOrCreateModel<IPlatformImpersonation>('PlatformImpersonation', schema);
