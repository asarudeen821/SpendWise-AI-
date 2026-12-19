import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';
import { USAGE_EVENT_SOURCES } from '../lib/usageEventsShape';

export const USAGE_SOURCES = USAGE_EVENT_SOURCES;
export type UsageSource = (typeof USAGE_SOURCES)[number];

export interface IUsageEvent {
  _id: string;
  merchantId: string;
  appId: string;
  employeeId: string;
  day: string;
  usedAt: Date;
  actions: number;
  source: UsageSource;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type UsageEvent = HydratedDocument<IUsageEvent>;

function fillDay(e: { day?: string; usedAt?: Date }) {
  if (!e.day && e.usedAt) e.day = new Date(e.usedAt).toISOString().slice(0, 10);
  if (!e.usedAt && e.day) e.usedAt = new Date(`${e.day}T12:00:00Z`);
}

const schema = createSchema<IUsageEvent>(
  {
    merchantId: { type: String, required: true },
    appId: { type: String, required: true },
    employeeId: { type: String, required: true },
    day: { type: String, required: true },
    usedAt: { type: Date, required: true },
    actions: { type: Number, required: true, default: 1 },
    source: { type: String, enum: USAGE_SOURCES, required: true, default: 'IMPORT' },
    createdBy: { type: String, default: null },
  },
  { collection: 'usage_events' },
);

schema.index({ merchantId: 1, appId: 1, employeeId: 1, day: 1 }, { unique: true });
schema.index({ merchantId: 1, day: 1 });

schema.pre('validate', function () {
  fillDay(this);
});

schema.pre('insertMany', function (docs: IUsageEvent[]) {
  for (const d of docs) fillDay(d);
});

export const UsageEvent = getOrCreateModel<IUsageEvent>('UsageEvent', schema);
