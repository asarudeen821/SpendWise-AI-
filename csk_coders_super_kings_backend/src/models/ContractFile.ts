import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IContractFile {
  _id: string;
  merchantId: string;
  contractId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  data: Buffer;
  uploadedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ContractFile = HydratedDocument<IContractFile>;

const schema = createSchema<IContractFile>(
  {
    merchantId: { type: String, required: true, index: true },
    contractId: { type: String, required: true, index: true },
    fileName: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    data: { type: Buffer, required: true },
    uploadedBy: { type: String, default: null },
  },
  { collection: 'contract_files' },
);

export const ContractFile = getOrCreateModel<IContractFile>('ContractFile', schema);
