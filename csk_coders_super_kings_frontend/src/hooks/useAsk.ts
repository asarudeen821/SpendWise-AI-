import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  ask as askStream,
  assistantKeys,
  type AssistantMessage,
  type Conversation,
  type Feedback,
  type StreamEvent,
  type UserMessage,
} from '@/api/assistant';
import { ApiError } from '@/api/api';
import { paths } from '@/lib/paths';
import { session } from '@/lib/session';

/** Where an answer is: waiting for its first words, arriving, finished, failed or stopped. */
export type AnswerState = 'thinking' | 'streaming' | 'done' | 'failed' | 'stopped';
/** `error`: what to tell the person when the answer failed (the screen has a default). */
export type ChatAnswer = AssistantMessage & { state: AnswerState; error?: string };

const RATE_LIMITED = "You've asked 30 questions this hour. Try again later.";
export type ChatMessage = UserMessage | ChatAnswer;

interface ChatState {
  conversationId: string | undefined;
  messages: ChatMessage[];
}

const EMPTY: ChatState = { conversationId: undefined, messages: [] };
let tempSeq = 0;
const tempId = (prefix: string) => `${prefix}-${Date.now()}-${(tempSeq += 1)}`;

const blankAnswer = (): ChatAnswer => ({
  id: tempId('pending'),
  role: 'assistant',
  text: '',
  rows: [],
  basis: null,
  sources: [],
  suggestions: [],
  feedback: null,
  state: 'thinking',
});

function applyEvent(answer: ChatAnswer, e: StreamEvent): ChatAnswer {
  switch (e.event) {
    case 'start':
      return { ...answer, id: e.data.messageId };
    case 'text':
      return { ...answer, text: answer.text + e.data.delta, state: 'streaming' };
    case 'final':
      return {
        ...answer,
        rows: e.data.table?.rows ?? [],
        basis: e.data.basis ?? null,
        sources: e.data.sources,
        suggestions: e.data.suggestions,
        provider: e.data.provider ?? null,
        unverified: e.data.unverified ?? false,
        state: 'done',
      };
    case 'error':
      // A part-way answer keeps its text; the server's message says what happened
      return { ...answer, state: 'failed', error: e.data.message };
  }
}

/**
 * The conversation on screen and the answer being streamed into it.
 * One AbortController per question: Stop, opening another chat, or leaving the page cancel it.
 */
export function useAsk(companySlug: string) {
  const [chat, setChat] = useState<ChatState>(EMPTY);
  // Latest state for the callbacks below (they read it when asked, not when rendered)
  const chatRef = useRef(chat);
  useEffect(() => {
    chatRef.current = chat;
  }, [chat]);
  const controller = useRef<AbortController | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const busy = chat.messages.some(
    (m) => m.role === 'assistant' && (m.state === 'thinking' || m.state === 'streaming'),
  );

  const updateAnswer = useCallback((answerId: string, change: (a: ChatAnswer) => ChatAnswer) => {
    setChat((prev) => ({
      ...prev,
      messages: prev.messages.map((m) =>
        m.role === 'assistant' && m.id === answerId ? change(m) : m,
      ),
    }));
  }, []);

  const abort = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
  }, []);

  useEffect(() => abort, [abort]);

  const ask = useCallback(
    async (rawQuestion: string) => {
      const question = rawQuestion.trim();
      if (!question || controller.current) return;

      const ctrl = new AbortController();
      controller.current = ctrl;
      const userMessage: UserMessage = { id: tempId('q'), role: 'user', text: question };
      let answer = blankAnswer();
      const conversationId = chatRef.current.conversationId;

      setChat((prev) => ({ ...prev, messages: [...prev.messages, userMessage, answer] }));

      const companyId = session.getCompanyId();
      try {
        for await (const e of askStream({ conversationId, question }, ctrl.signal)) {
          const previousId = answer.id;
          answer = applyEvent(answer, e);
          const next = answer;
          updateAnswer(previousId, () => next);

          if (e.event === 'start' && e.data.conversationId !== conversationId) {
            const id = e.data.conversationId;
            setChat((prev) => ({ ...prev, conversationId: id }));
            navigate(paths.ask(companySlug, id), { replace: true });
          }
        }
        if (ctrl.signal.aborted) updateAnswer(answer.id, (a) => ({ ...a, state: 'stopped' }));
      } catch (err) {
        if (err instanceof ApiError && err.code === 'SESSION_EXPIRED') return; // already signed out
        const state: AnswerState = ctrl.signal.aborted ? 'stopped' : 'failed';
        const error = err instanceof ApiError && err.status === 429 ? RATE_LIMITED : undefined;
        updateAnswer(answer.id, (a) => ({ ...a, state, error }));
      } finally {
        if (controller.current === ctrl) controller.current = null;
        void queryClient.invalidateQueries({ queryKey: assistantKeys.conversations(companyId) });
      }
    },
    [companySlug, navigate, queryClient, updateAnswer],
  );

  /** Ask the failed question again, in place of the failed answer. */
  const retry = useCallback(
    (answerId: string) => {
      const { messages } = chatRef.current;
      const i = messages.findIndex((m) => m.id === answerId);
      const before = messages[i - 1];
      if (i < 1 || before?.role !== 'user') return;
      setChat((prev) => ({
        ...prev,
        messages: prev.messages.filter((m) => m.id !== answerId && m.id !== before.id),
      }));
      void ask(before.text);
    },
    [ask],
  );

  /** Show a past conversation (from GET /assistant/conversations/:id). */
  const load = useCallback(
    (conversation: Conversation) => {
      abort();
      setChat({
        conversationId: conversation.id,
        messages: conversation.messages.map((m) =>
          m.role === 'assistant' ? { ...m, state: 'done' as const } : m,
        ),
      });
    },
    [abort],
  );

  /** Clear the screen for a new conversation. */
  const reset = useCallback(() => {
    abort();
    setChat(EMPTY);
  }, [abort]);

  const setFeedback = useCallback(
    (answerId: string, feedback: Feedback) => updateAnswer(answerId, (a) => ({ ...a, feedback })),
    [updateAnswer],
  );

  return {
    conversationId: chat.conversationId,
    messages: chat.messages,
    busy,
    ask,
    retry,
    stop: abort,
    load,
    reset,
    setFeedback,
  };
}
