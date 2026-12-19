import { Schema, type HydratedDocument } from 'mongoose';
import { createSchema, getOrCreateModel } from './_helpers';

export const ASSISTANT_PROVIDERS = ['gemini', 'groq', 'fallback'] as const;
export type AssistantProvider = (typeof ASSISTANT_PROVIDERS)[number];

export interface AnswerRow {
  label: string;
  detail?: string;
  value: number | string;
  valueFormatted?: string;
}

export interface AnswerPayload {
  table: { rows: AnswerRow[] } | null;
  sources: { label: string; href: string }[];
  basis: string | null;
  suggestions: string[];
  unverified?: boolean;
}

export interface IAssistantMessage {
  _id: string;
  merchantId: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  payload: AnswerPayload | null;
  provider: AssistantProvider | null;
  helpful: boolean | null;
  createdAt: Date;
  updatedAt: Date;
}

export type AssistantMessage = HydratedDocument<IAssistantMessage>;

const schema = createSchema<IAssistantMessage>(
  {
    merchantId: { type: String, required: true, index: true },
    conversationId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: null },
    provider: { type: String, default: null },
    helpful: { type: Boolean, default: null },
  },
  { collection: 'assistant_messages' },
);

export const AssistantMessage = getOrCreateModel<IAssistantMessage>('AssistantMessage', schema);
