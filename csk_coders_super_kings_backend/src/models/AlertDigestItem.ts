import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IAlertDigestItem {
  _id: string;
  merchantId: string;
  userId: string;
  ruleKey: string;
  title: string;
  body: string;
  link: string | null;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type AlertDigestItem = HydratedDocument<IAlertDigestItem>;

const schema = createSchema<IAlertDigestItem>(
  {
    merchantId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    ruleKey: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    link: { type: String, default: null },
    sentAt: { type: Date, default: null },
  },
  { collection: 'alert_digest_items' },
);

export const AlertDigestItem = getOrCreateModel<IAlertDigestItem>('AlertDigestItem', schema);
