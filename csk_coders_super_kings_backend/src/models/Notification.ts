import type { HydratedDocument } from 'mongoose';
import { categoryOf, type NotificationCategory } from '../lib/notifyCategory';
import { createSchema, getOrCreateModel } from './_helpers';

export interface INotification {
  _id: string;
  merchantId: string;
  userId: string;
  type: string;
  category: NotificationCategory;
  title: string;
  body: string | null;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
}

export type Notification = HydratedDocument<INotification>;

const schema = createSchema<INotification>(
  {
    merchantId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    type: { type: String, required: true },
    category: { type: String, required: true, default: 'SYSTEM' },
    title: { type: String, required: true },
    body: { type: String, default: null },
    link: { type: String, default: null },
    readAt: { type: Date, default: null },
  },
  { collection: 'notifications', timestamps: { createdAt: true, updatedAt: false } },
);

schema.index({ userId: 1, readAt: 1 });

schema.pre('validate', function () {
  if (!this.isModified('category')) {
    this.category = categoryOf(this.type);
  }
});

schema.pre('insertMany', function (docs: INotification[]) {
  for (const d of docs) {
    if (!d.category) d.category = categoryOf(d.type);
  }
});

export const Notification = getOrCreateModel<INotification>('Notification', schema);
