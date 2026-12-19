import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const EVIDENCE_KINDS = ['INVOICE', 'CREDIT_NOTE', 'SCREENSHOT'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export interface IExecutionEvidence {
  _id: string;
  merchantId: string;
  taskId: string;
  kind: EvidenceKind;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  data: Buffer;
  amount: number | null;
  uploadedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ExecutionEvidence = HydratedDocument<IExecutionEvidence>;

const schema = createSchema<IExecutionEvidence>(
  {
    merchantId: { type: String, required: true, index: true },
    taskId: { type: String, required: true },
    kind: { type: String, enum: EVIDENCE_KINDS, required: true },
    fileName: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    data: { type: Buffer, required: true },
    amount: { type: Number, default: null },
    uploadedBy: { type: String, default: null },
  },
  { collection: 'execution_evidence' },
);

schema.index({ taskId: 1, createdAt: 1 });

export const ExecutionEvidence = getOrCreateModel<IExecutionEvidence>('ExecutionEvidence', schema);
