import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';
import { APPROVAL_STEPS, type ApprovalStep } from './Approval';

export interface IApprovalChainStep {
  _id: string;
  merchantId: string;
  step: ApprovalStep;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type ApprovalChainStep = HydratedDocument<IApprovalChainStep>;

const schema = createSchema<IApprovalChainStep>(
  {
    merchantId: { type: String, required: true },
    step: { type: String, enum: APPROVAL_STEPS, required: true },
    enabled: { type: Boolean, required: true, default: true },
  },
  { collection: 'approval_chain_steps' },
);

schema.index({ merchantId: 1, step: 1 }, { unique: true });

export const ApprovalChainStep = getOrCreateModel<IApprovalChainStep>('ApprovalChainStep', schema);
