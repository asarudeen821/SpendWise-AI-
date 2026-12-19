import { Schema, type HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';
import { nextSequence } from './Counter';

export const SUPPORT_TOPICS = ['BILLING', 'DATA_SYNC', 'SAVINGS', 'ACCOUNT_ACCESS', 'BUG', 'OTHER'] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];

export type BrowserInfo = Record<string, string | number>;

export interface ISupportTicket {
  _id: string;
  ticketNo: number;
  userId: string;
  merchantId: string | null;
  topic: SupportTopic;
  message: string;
  screenshot: Buffer | null;
  screenshotMime: string | null;
  screenshotBytes: number | null;
  userAgent: string | null;
  browserInfo: BrowserInfo | null;
  status: 'OPEN' | 'CLOSED';
  createdAt: Date;
  updatedAt: Date;
}

export type SupportTicket = HydratedDocument<ISupportTicket>;

export const ticketNumber = (no: number | string) => `SW-${no}`;

const schema = createSchema<ISupportTicket>(
  {
    ticketNo: { type: Number, required: true, unique: true },
    userId: { type: String, required: true },
    merchantId: { type: String, default: null },
    topic: { type: String, enum: SUPPORT_TOPICS, required: true },
    message: { type: String, required: true },
    screenshot: { type: Buffer, default: null },
    screenshotMime: { type: String, default: null },
    screenshotBytes: { type: Number, default: null },
    userAgent: { type: String, default: null },
    browserInfo: { type: Schema.Types.Mixed, default: null },
    status: { type: String, enum: ['OPEN', 'CLOSED'], required: true, default: 'OPEN' },
  },
  { collection: 'support_tickets' },
);

schema.index({ userId: 1, createdAt: 1 });

schema.pre('validate', async function () {
  if (this.isNew && (this.ticketNo === null || this.ticketNo === undefined)) {
    this.ticketNo = await nextSequence('support_ticket_no_seq', 10423);
  }
});

export const SupportTicket = getOrCreateModel<ISupportTicket>('SupportTicket', schema);
