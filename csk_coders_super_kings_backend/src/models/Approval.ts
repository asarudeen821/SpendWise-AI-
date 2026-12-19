import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';
import { nextSequence } from './Counter';
import { ROLES, type Role } from './Membership';

export const APPROVAL_STATUSES = ['IN_APPROVAL', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];
export const APPROVAL_STEPS = ['APP_OWNER', 'FINANCE', 'PROCUREMENT'] as const;
export type ApprovalStep = (typeof APPROVAL_STEPS)[number];

export interface IApproval {
  _id: string;
  merchantId: string;
  number: number | null;
  recommendationId: string | null;
  title: string;
  amount: number;
  status: ApprovalStatus;
  currentStep: ApprovalStep | 'DONE';
  version: number;
  createdBy: string | null;
  currentStepRole: Role | null;
  currentStepName: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Approval = HydratedDocument<IApproval>;

const schema = createSchema<IApproval>(
  {
    merchantId: { type: String, required: true },
    number: { type: Number, default: null },
    recommendationId: { type: String, default: null },
    title: { type: String, required: true },
    amount: { type: Number, required: true, default: 0 },
    status: { type: String, enum: APPROVAL_STATUSES, required: true, default: 'IN_APPROVAL' },
    currentStep: { type: String, enum: [...APPROVAL_STEPS, 'DONE'], required: true, default: 'APP_OWNER' },
    version: { type: Number, required: true, default: 1 },
    createdBy: { type: String, default: null },
    currentStepRole: { type: String, enum: [...ROLES, null], default: null },
    currentStepName: { type: String, default: null },
  },
  { collection: 'approvals' },
);

schema.index({ merchantId: 1, status: 1 });
schema.index({ number: 1 }, { unique: true, sparse: true });
schema.index(
  { recommendationId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      recommendationId: { $type: 'string' },
      status: { $in: ['IN_APPROVAL', 'CHANGES_REQUESTED', 'APPROVED'] },
    },
  },
);

schema.pre('save', async function () {
  if (this.isNew && (this.number === null || this.number === undefined)) {
    this.number = await nextSequence('approval_number_seq', 1001);
  }
});

export const Approval = getOrCreateModel<IApproval>('Approval', schema);
