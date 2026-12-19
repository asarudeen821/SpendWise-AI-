import { notFound, unprocessable } from '../../lib/errors';
import { paginate } from '../../lib/pagination';
import type { TenantDb } from '../../lib/tenant';
import { AssistantConversation, AssistantMessage } from '../../models';
import type { AnswerPayload } from '../../models/AssistantMessage';

/*
 * Conversations belong to one person in one company: TenantDb keeps other companies out, and every
 * query here also filters on the user, so colleagues never see each other's questions.
 */

export function serializeMessage(m: AssistantMessage) {
  const p: AnswerPayload | null = m.payload ?? null;
  return {
    id: m.id,
    role: m.role,
    text: m.content,
    table: p?.table ?? null,
    basis: p?.basis ?? null,
    sources: p?.sources ?? [],
    suggestions: p?.suggestions ?? [],
    helpful: m.helpful ?? null,
    /** fallback = the keyword router answered (no model). */
    provider: m.provider ?? null,
    unverified: p?.unverified ?? false,
    createdAt: m.createdAt,
  };
}

export async function listConversations(db: TenantDb, userId: string, q: { limit: number; cursor?: string }) {
  const { rows, nextCursor } = await paginate(AssistantConversation, {
    where: db.scope({ userId }),
    limit: q.limit,
    cursor: q.cursor,
  });
  return {
    items: rows.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt })),
    nextCursor,
  };
}

/** This person's own conversation, or 404 (also for a colleague's, so ids can't be probed). */
export async function ownConversation(db: TenantDb, userId: string, id: string) {
  const conversation = await db.findOne(AssistantConversation, { _id: id, userId });
  if (!conversation) throw notFound('Conversation not found');
  return conversation;
}

export async function getConversation(db: TenantDb, userId: string, id: string) {
  const conversation = await ownConversation(db, userId, id);
  const messages = await AssistantMessage.find(db.scope({ conversationId: conversation.id }))
    .sort({ createdAt: 1, role: -1 }); // a question sorts before its answer if stamped together
  return { id: conversation.id, title: conversation.title, updatedAt: conversation.updatedAt, messages: messages.map(serializeMessage) };
}

/** The last few turns, oldest first, for the model's context. */
export async function recentHistory(db: TenantDb, conversationId: string, take = 6) {
  const rows = await AssistantMessage.find(db.scope({ conversationId, content: { $ne: '' } }))
    .sort({ createdAt: -1, role: 1 })
    .limit(take);
  return rows.reverse().map((m) => ({ role: m.role, text: m.content }));
}

export async function setFeedback(db: TenantDb, userId: string, messageId: string, helpful: boolean | null) {
  const message = await db.findOne(AssistantMessage, { _id: messageId, userId });
  if (!message) throw notFound('Answer not found');
  if (message.role !== 'assistant') throw unprocessable('Only answers can be rated', 'NOT_AN_ANSWER');
  const before = message.helpful ?? null;
  message.helpful = helpful;
  await message.save();
  return { message, before };
}
