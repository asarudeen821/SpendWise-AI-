import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IAppSeat {
  _id: string;
  merchantId: string;
  appId: string;
  employeeId: string;
  assignedAt: Date;
  lastActiveAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type AppSeat = HydratedDocument<IAppSeat>;

const schema = createSchema<IAppSeat>(
  {
    merchantId: { type: String, required: true, index: true },
    appId: { type: String, required: true },
    employeeId: { type: String, required: true, index: true },
    assignedAt: { type: Date, required: true, default: () => new Date() },
    lastActiveAt: { type: Date, default: null },
  },
  { collection: 'app_seats' },
);

schema.index({ appId: 1, employeeId: 1 }, { unique: true });

export const AppSeat = getOrCreateModel<IAppSeat>('AppSeat', schema);
