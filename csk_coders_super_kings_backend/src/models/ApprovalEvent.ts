import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';
import { APPROVAL_STEPS, type ApprovalStep } from './Approval';

export const APPROVAL_DECISIONS = ['APPROVE', 'REQUEST_CHANGES', 'REJECT', 'RESUBMIT'] as const;
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number];

export interface IApprovalEvent {
  _id: string;
  merchantId: string;
  approvalId: string;
  step: ApprovalStep;
  actorUserId: string | null;
  decision: ApprovalDecision;
  note: string | null;
  version: number;
  createdAt: Date;
}

export type ApprovalEvent = HydratedDocument<IApprovalEvent>;

const schema = createSchema<IApprovalEvent>(
  {
    merchantId: { type: String, required: true, index: true },
    approvalId: { type: String, required: true },
    step: { type: String, enum: APPROVAL_STEPS, required: true },
    actorUserId: { type: String, default: null },
    decision: { type: String, enum: APPROVAL_DECISIONS, required: true },
    note: { type: String, default: null },
    version: { type: Number, required: true, default: 1 },
  },
  { collection: 'approval_events', timestamps: { createdAt: true, updatedAt: false } },
);

schema.index({ approvalId: 1, createdAt: 1 });

export const ApprovalEvent = getOrCreateModel<IApprovalEvent>('ApprovalEvent', schema);
