import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IAlertDelivery {
  _id: string;
  merchantId: string;
  ruleKey: string;
  fingerprint: string;
  delivered: boolean;
  recipients: number;
  createdAt: Date;
  updatedAt: Date;
}

export type AlertDelivery = HydratedDocument<IAlertDelivery>;

const schema = createSchema<IAlertDelivery>(
  {
    merchantId: { type: String, required: true, index: true },
    ruleKey: { type: String, required: true },
    fingerprint: { type: String, required: true },
    delivered: { type: Boolean, required: true },
    recipients: { type: Number, required: true, default: 0 },
  },
  { collection: 'alert_deliveries' },
);

schema.index({ merchantId: 1, ruleKey: 1, fingerprint: 1 });

export const AlertDelivery = getOrCreateModel<IAlertDelivery>('AlertDelivery', schema);
