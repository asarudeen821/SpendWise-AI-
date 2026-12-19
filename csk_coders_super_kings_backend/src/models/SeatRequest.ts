import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const SEAT_REQUEST_STATUSES = ['OPEN', 'MET'] as const;

export interface ISeatRequest {
  _id: string;
  merchantId: string;
  appId: string;
  employeeId: string;
  status: (typeof SEAT_REQUEST_STATUSES)[number];
  metAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type SeatRequest = HydratedDocument<ISeatRequest>;

const schema = createSchema<ISeatRequest>(
  {
    merchantId: { type: String, required: true },
    appId: { type: String, required: true },
    employeeId: { type: String, required: true },
    status: { type: String, enum: SEAT_REQUEST_STATUSES, required: true, default: 'OPEN' },
    metAt: { type: Date, default: null },
  },
  { collection: 'seat_requests' },
);

schema.index({ merchantId: 1, appId: 1, status: 1, createdAt: 1 });

export const SeatRequest = getOrCreateModel<ISeatRequest>('SeatRequest', schema);
