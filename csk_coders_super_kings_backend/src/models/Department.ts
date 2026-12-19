import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IDepartment {
  _id: string;
  merchantId: string;
  name: string;
  costCentre: string | null;
  headUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Department = HydratedDocument<IDepartment>;

const schema = createSchema<IDepartment>(
  {
    merchantId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    costCentre: { type: String, default: null },
    headUserId: { type: String, default: null },
  },
  { collection: 'departments' },
);

schema.index({ merchantId: 1, name: 1 }, { unique: true });
schema.index(
  { merchantId: 1, costCentre: 1 },
  {
    unique: true,
    collation: { locale: 'en', strength: 2 },
    partialFilterExpression: { costCentre: { $type: 'string' } },
  },
);

export const Department = getOrCreateModel<IDepartment>('Department', schema);
