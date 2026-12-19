import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';
import { nextSequence } from './Counter';

export const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'DONE', 'VERIFIED', 'FAILED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_MODES = ['API', 'MANUAL', 'MIXED'] as const;
export type TaskMode = (typeof TASK_MODES)[number];

export interface IExecutionTask {
  _id: string;
  merchantId: string;
  approvalId: string;
  recommendationId: string | null;
  title: string;
  amount: number;
  status: TaskStatus;
  assigneeId: string | null;
  number: number | null;
  mode: TaskMode;
  connector: string | null;
  detail: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  attempts: number;
  nextAttemptAt: Date | null;
  startedAt: Date | null;
  doneAt: Date | null;
  doneBy: string | null;
  verifiedAt: Date | null;
  verifiedBy: string | null;
  vendorCountOk: boolean | null;
  inventoryOk: boolean | null;
  realisedAmount: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ExecutionTask = HydratedDocument<IExecutionTask>;

const schema = createSchema<IExecutionTask>(
  {
    merchantId: { type: String, required: true },
    approvalId: { type: String, required: true },
    recommendationId: { type: String, default: null },
    title: { type: String, required: true },
    amount: { type: Number, required: true, default: 0 },
    status: { type: String, enum: TASK_STATUSES, required: true, default: 'TODO' },
    assigneeId: { type: String, default: null },
    number: { type: Number, default: null },
    mode: { type: String, enum: TASK_MODES, required: true, default: 'MANUAL' },
    connector: { type: String, default: null },
    detail: { type: String, default: null },
    errorCode: { type: String, default: null },
    errorMessage: { type: String, default: null },
    attempts: { type: Number, required: true, default: 0 },
    nextAttemptAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    doneAt: { type: Date, default: null },
    doneBy: { type: String, default: null },
    verifiedAt: { type: Date, default: null },
    verifiedBy: { type: String, default: null },
    vendorCountOk: { type: Boolean, default: null },
    inventoryOk: { type: Boolean, default: null },
    realisedAmount: { type: Number, default: null },
  },
  { collection: 'execution_tasks' },
);

schema.index({ approvalId: 1 }, { unique: true });
schema.index({ merchantId: 1, status: 1 });
schema.index({ merchantId: 1, mode: 1, status: 1 });
schema.index({ merchantId: 1, number: 1 }, { unique: true, sparse: true });

schema.pre('save', async function () {
  if (this.isNew && (this.number === null || this.number === undefined)) {
    this.number = await nextSequence('execution_number_seq', 1001);
  }
});

export const ExecutionTask = getOrCreateModel<IExecutionTask>('ExecutionTask', schema);
