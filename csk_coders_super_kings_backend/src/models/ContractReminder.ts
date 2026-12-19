import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IContractReminder {
  _id: string;
  merchantId: string;
  contractId: string;
  daysBefore: number;
  remindOn: string;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ContractReminder = HydratedDocument<IContractReminder>;

const schema = createSchema<IContractReminder>(
  {
    merchantId: { type: String, required: true, index: true },
    contractId: { type: String, required: true, index: true },
    daysBefore: { type: Number, required: true },
    remindOn: { type: String, required: true },
    sentAt: { type: Date, default: null },
  },
  { collection: 'contract_reminders' },
);

export const ContractReminder = getOrCreateModel<IContractReminder>('ContractReminder', schema);
