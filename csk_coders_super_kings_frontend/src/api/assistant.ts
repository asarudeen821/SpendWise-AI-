import { z } from 'zod';
import { api, apiStream } from './api';
import { readEvents } from './sse';

/*
 * Ask SpendWise, as the backend serves it (MSW mirrors it in mock mode).
 * POST /assistant/ask answers as text/event-stream: start → text… → final (or error).
 */

/** Screens an answer may link to. Links from the server are only shown if they point at one of these. */
export const SCREENS = [
  'overview',
  'subscriptions',
  'applications',
  'vendors',
  'contracts',
  'licences',
  'people',
  'usage',
  'recommendations',
  'approvals',
  'execution',
  'renewals',
  'integrations',
  'reports',
] as const;
export type Screen = (typeof SCREENS)[number];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True only for a path to a known screen of this company, e.g. /m/acme/renewals or /m/acme/apps/123. */
export function isScreenHref(href: string, companySlug: string): boolean {
  const re = new RegExp(
    `^/m/${escapeRe(encodeURIComponent(companySlug))}/(${SCREENS.join('|')})(/[\\w-]+)?$`,
  );
  return re.test(href);
}

const answerRow = z.object({
  label: z.string(),
  detail: z.string().optional(),
  value: z.union([z.number(), z.string()]),
  /** Ready to show (e.g. "₹3.8 L"); without it numbers are shown in en-IN style. */
  valueFormatted: z.string().optional(),
});
export type AnswerRow = z.infer<typeof answerRow>;

/** A link to a SpendWise screen, e.g. { label: 'See savings ideas', href: '/m/acme/recommendations' }. */
const source = z.object({ label: z.string(), href: z.string() });
export type Source = z.infer<typeof source>;

export type Feedback = boolean | null;

export interface UserMessage {
  id: string;
  role: 'user';
  text: string;
}

export interface AssistantMessage {
  id: string;
  role: 'assistant';
  text: string;
  rows: AnswerRow[];
  basis: string | null;
  sources: Source[];
  suggestions: string[];
  feedback: Feedback;
  /** Who wrote it: gemini, groq, or fallback (the keyword router, no model). Missing on older answers. */
  provider?: string | null;
  /** The answer quoted a number no tool returned: the screen asks the person to check it. */
  unverified?: boolean;
}

export type Message = UserMessage | AssistantMessage;

export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}

export interface ConversationList {
  items: ConversationSummary[];
  nextCursor: string | null;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
}

/** A message as GET /assistant/conversations/:id sends it. */
export interface ServerMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  table: { rows: AnswerRow[] } | null;
  basis: string | null;
  sources: Source[];
  suggestions: string[];
  helpful: Feedback;
  provider?: string | null;
  unverified?: boolean;
}

export interface ServerConversation {
  id: string;
  title: string;
  messages: ServerMessage[];
}

const fromServer = (m: ServerMessage): Message =>
  m.role === 'user'
    ? { id: m.id, role: 'user', text: m.text }
    : {
        id: m.id,
        role: 'assistant',
        text: m.text,
        rows: m.table?.rows ?? [],
        basis: m.basis,
        sources: m.sources,
        suggestions: m.suggestions,
        feedback: m.helpful,
        provider: m.provider ?? null,
        unverified: m.unverified ?? false,
      };

export interface AskRequest {
  conversationId?: string;
  question: string;
}

/** Every event the ask stream may send. Unknown event names are skipped. */
export const streamEvent = z.discriminatedUnion('event', [
  z.object({
    event: z.literal('start'),
    data: z.object({ conversationId: z.string(), messageId: z.string(), title: z.string() }),
  }),
  z.object({ event: z.literal('text'), data: z.object({ delta: z.string() }) }),
  z.object({
    event: z.literal('final'),
    data: z.object({
      sources: z.array(source),
      table: z.object({ rows: z.array(answerRow) }).optional(),
      basis: z.string().nullish(),
      suggestions: z.array(z.string()).default([]),
      provider: z.string().optional(),
      unverified: z.boolean().optional(),
    }),
  }),
  z.object({
    event: z.literal('error'),
    data: z.object({ code: z.string(), message: z.string() }),
  }),
]);
export type StreamEvent = z.infer<typeof streamEvent>;
const KNOWN_EVENTS = new Set(['start', 'text', 'final', 'error']);

/** The stream broke its contract (bad JSON, bad shape, or it ended without "final"). */
export class StreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StreamError';
  }
}

export const assistantKeys = {
  all: (companyId: string | null) => ['assistant', companyId] as const,
  conversations: (companyId: string | null) => ['assistant', companyId, 'conversations'] as const,
  conversation: (companyId: string | null, id: string) =>
    ['assistant', companyId, 'conversation', id] as const,
};

export const listConversations = (signal?: AbortSignal) =>
  api<ConversationList>('/assistant/conversations', { signal });

export const getConversation = async (id: string, signal?: AbortSignal): Promise<Conversation> => {
  const c = await api<ServerConversation>(`/assistant/conversations/${encodeURIComponent(id)}`, {
    signal,
  });
  return { id: c.id, title: c.title, messages: c.messages.map(fromServer) };
};

/** helpful: null clears it (Undo). */
export const sendFeedback = (messageId: string, helpful: Feedback) =>
  api<void>('/assistant/feedback', { method: 'POST', body: { messageId, helpful } });

/** Asks a question and yields the answer's events as they arrive. Ends after "final" or "error". */
export async function* ask(body: AskRequest, signal: AbortSignal): AsyncGenerator<StreamEvent> {
  const res = await apiStream('/assistant/ask', {
    method: 'POST',
    body,
    signal,
    headers: { Accept: 'text/event-stream' },
  });

  for await (const raw of readEvents(res, signal)) {
    if (!KNOWN_EVENTS.has(raw.event)) continue;
    let data: unknown;
    try {
      data = JSON.parse(raw.data);
    } catch {
      throw new StreamError(`Bad JSON in "${raw.event}" event`);
    }
    const parsed = streamEvent.safeParse({ event: raw.event, data });
    if (!parsed.success) throw new StreamError(`Bad "${raw.event}" event`);
    yield parsed.data;
    if (parsed.data.event === 'final' || parsed.data.event === 'error') return;
  }
  if (!signal.aborted) throw new StreamError('The answer stopped before it finished');
}
