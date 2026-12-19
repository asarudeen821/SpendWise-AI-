import { Schema, type HydratedDocument } from 'mongoose';
import { getOrCreateModel } from './_helpers';

export interface IJobLock {
  _id: string;
  owner: string;
  lockedAt: Date;
  lockedUntil: Date;
}

export type JobLock = HydratedDocument<IJobLock>;

const schema = new Schema<IJobLock>(
  {
    _id: { type: String, required: true },
    owner: { type: String, required: true },
    lockedAt: { type: Date, required: true },
    lockedUntil: { type: Date, required: true },
  },
  { collection: 'job_locks' },
);

export const JobLock = getOrCreateModel<IJobLock>('JobLock', schema);
