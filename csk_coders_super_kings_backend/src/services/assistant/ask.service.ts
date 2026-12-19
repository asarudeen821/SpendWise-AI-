import { randomUUID } from 'crypto';
import type { Request, Response } from 'express';
import { writeAudit } from '../../lib/audit';
import { notFound } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { withTenant } from '../../lib/tenant';
import { AssistantConversation, AssistantMessage, Membership, Merchant } from '../../models';
import type { AnswerPayload, AssistantProvider } from '../../models/AssistantMessage';
import type { AskBody } from '../../validators/assistant';
import { ownConversation, recentHistory } from './conversations.service';
import { AnswerInterrupted, answerQuestion, type AnswerResult } from './llm';
import { toHref, type ToolDisplay } from './tools';

const PING_MS = 15_000;
const DEFAULT_SUGGESTIONS = ['What software are we paying for?', 'How much can we save?', 'What is renewing in the next 60 days?'];

const titleOf = (q: string) => (q.length > 60 ? `${q.slice(0, 59).trimEnd()}…` : q);

export function payloadOf(display: ToolDisplay | null, slug: string): AnswerPayload {
  return {
    table: display?.rows.length ? { rows: display.rows } : null,
    sources: (display?.sources ?? []).map((s) => ({ label: s.label, href: toHref(slug, s.screen) })),
    basis: display?.basis ?? null,
    suggestions: display?.suggestions.length ? display.suggestions : DEFAULT_SUGGESTIONS,
  };
}

/**
 * POST /api/assistant/ask. Checks run before the stream opens (so 400/404 are normal JSON errors);
 * after that, every outcome is an SSE event, because the error handler can't answer once headers are out.
 */
export async function ask(req: Request, res: Response) {
  const body = req.valid.body as AskBody;
  const db = req.db;
  const userId = req.user.id;
  const merchantId = req.merchantId as string;

  const merchant = await Merchant.findById(merchantId).select('name slug');
  if (!merchant) throw notFound('Company not found');
  const others = await Membership.find({ userId, merchantId: { $ne: merchantId } }).select('merchantId');
  const otherMerchants = others.length
    ? await Merchant.find({ _id: { $in: others.map((m) => m.merchantId) } }).select('name')
    : [];
  const otherCompanies = otherMerchants.map((m) => m.name);

  let history: { role: 'user' | 'assistant'; text: string }[] = [];
  if (body.conversationId) {
    await ownConversation(db, userId, body.conversationId); // 404 for anyone else's
    history = await recentHistory(db, body.conversationId);
  }
  await req.releaseDb();

  const who = { merchantId, actorId: userId, requestId: req.requestId ?? null };
  const { conversation } = await withTenant(merchantId, async (w) => {
    const c = body.conversationId
      ? await w.findOne(AssistantConversation, { _id: body.conversationId, userId })
      : await w.create(AssistantConversation, { userId, title: titleOf(body.question) });
    if (!c) throw notFound('Conversation not found');
    await w.create(AssistantMessage, { conversationId: c.id, userId, role: 'user', content: body.question });
    return { conversation: c };
  });
  const messageId = randomUUID();

  // ---- the stream opens here ----
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const send = (event: string, data: unknown) => {
    if (!res.writableEnded && !res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const ping = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) res.write(': ping\n\n');
  }, PING_MS);

  const client = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) client.abort();
  });

  send('start', { conversationId: conversation.id, messageId, title: conversation.title });

  let streamed = '';
  let result: AnswerResult | null = null;
  let failure: { code: string; message: string } | null = null;
  let provider: AssistantProvider | null = null;
  try {
    result = await answerQuestion({
      ctx: {
        withDb: (fn) => withTenant(merchantId, fn),
        company: { name: merchant.name, slug: merchant.slug },
        otherCompanies,
      },
      question: body.question,
      history,
      signal: client.signal,
      onText: (delta) => {
        streamed += delta;
        send('text', { delta });
      },
    });
    provider = result.provider;
  } catch (e) {
    if (e instanceof AnswerInterrupted) {
      provider = e.provider;
      failure = { code: 'ANSWER_INTERRUPTED', message: "I couldn't finish that answer. Try asking in another way." };
    } else if (!client.signal.aborted) {
      logger.error({ err: (e as Error).message, requestId: req.requestId }, 'assistant answer failed');
      failure = { code: 'ASSISTANT_FAILED', message: "SpendWise couldn't answer that just now. Try again." };
    }
  } finally {
    clearInterval(ping);
  }

  const stopped = client.signal.aborted;
  const payload = result ? { ...payloadOf(result.display, merchant.slug), ...(result.unverified ? { unverified: true } : {}) } : null;
  const text = result?.text ?? streamed;

  // Save what the person saw (also a partial or stopped answer), then audit. No question text in either.
  try {
    await withTenant(merchantId, async (w) => {
      await w.create(AssistantMessage, {
        _id: messageId,
        conversationId: conversation.id,
        userId,
        role: 'assistant',
        content: text,
        payload,
        provider,
      });
      await w.updateOne(AssistantConversation, { _id: conversation.id }, { $set: { updatedAt: new Date() } });
      await writeAudit(
        who,
        'assistant.ask',
        'AssistantConversation',
        conversation.id,
        body.conversationId ? 'Asked SpendWise a follow-up question' : 'Asked SpendWise a question',
        {
          messageId,
          provider,
          fallback: provider === 'fallback',
          tools: result?.tools ?? [],
          skipped: (result?.skipped ?? []).map((s) => s.split(':')[0]),
          outcome: stopped ? 'stopped' : failure ? failure.code : 'answered',
          unverified: result?.unverified ?? false,
        },
      );
    });
  } catch (e) {
    logger.error({ err: (e as Error).message, requestId: req.requestId }, 'saving the assistant answer failed');
  }

  if (!stopped) {
    if (failure) send('error', failure);
    else if (result && payload) {
      send('final', {
        messageId,
        provider: result.provider,
        sources: payload.sources,
        ...(payload.table ? { table: payload.table } : {}),
        basis: payload.basis,
        suggestions: payload.suggestions,
        unverified: result.unverified,
      });
    }
  }
  if (!res.writableEnded) res.end();
}
