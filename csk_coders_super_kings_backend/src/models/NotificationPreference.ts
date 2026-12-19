import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const DELIVERY_MODES = ['INSTANT', 'DAILY_DIGEST'] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];

export interface INotificationPreference {
  _id: string;
  merchantId: string;
  userId: string;
  delivery: DeliveryMode;
  createdAt: Date;
  updatedAt: Date;
}

export type NotificationPreference = HydratedDocument<INotificationPreference>;

const schema = createSchema<INotificationPreference>(
  {
    merchantId: { type: String, required: true },
    userId: { type: String, required: true },
    delivery: { type: String, enum: DELIVERY_MODES, required: true },
  },
  { collection: 'notification_preferences' },
);

schema.index({ merchantId: 1, userId: 1 }, { unique: true });

export const NotificationPreference = getOrCreateModel<INotificationPreference>('NotificationPreference', schema);
