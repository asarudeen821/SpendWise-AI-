import type { HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export interface IAssistantConversation {
  _id: string;
  merchantId: string;
  userId: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
}

export type AssistantConversation = HydratedDocument<IAssistantConversation>;

const schema = createSchema<IAssistantConversation>(
  {
    merchantId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    title: { type: String, required: true },
  },
  { collection: 'assistant_conversations' },
);

export const AssistantConversation = getOrCreateModel<IAssistantConversation>('AssistantConversation', schema);
