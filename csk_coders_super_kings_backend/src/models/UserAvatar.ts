import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IUserAvatar {
  _id: string;
  userId: string;
  image: Buffer;
  mime: string;
  createdAt: Date;
}

export type UserAvatar = HydratedDocument<IUserAvatar>;

const schema = createSchema<IUserAvatar>(
  {
    userId: { type: String, required: true, unique: true },
    image: { type: Buffer, required: true },
    mime: { type: String, required: true },
  },
  { collection: 'user_avatars', timestamps: { createdAt: true, updatedAt: false } },
);

export const UserAvatar = getOrCreateModel<IUserAvatar>('UserAvatar', schema);
