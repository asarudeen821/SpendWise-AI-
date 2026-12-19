import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';
import type { Role } from './Membership';

export interface IAlertRule {
  _id: string;
  merchantId: string;
  key: string;
  enabled: boolean;
  recipientsRoles: Role[];
  createdAt: Date;
  updatedAt: Date;
}

export type AlertRule = HydratedDocument<IAlertRule>;

const schema = createSchema<IAlertRule>(
  {
    merchantId: { type: String, required: true },
    key: { type: String, required: true },
    enabled: { type: Boolean, required: true, default: true },
    recipientsRoles: { type: [String], required: true, default: [] },
  },
  { collection: 'alert_rules' },
);

schema.index({ merchantId: 1, key: 1 }, { unique: true });

export const AlertRule = getOrCreateModel<IAlertRule>('AlertRule', schema);
