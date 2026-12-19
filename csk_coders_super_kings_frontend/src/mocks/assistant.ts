import { delay, http, HttpResponse } from 'msw';
import type {
  AnswerRow,
  AskRequest,
  ConversationList,
  Feedback,
  ServerConversation,
  ServerMessage,
  Source,
} from '@/api/assistant';
import type { NavCounts } from '@/api/nav';
import { sseFrame } from '@/api/sse';
import { env } from '@/lib/env';

/*
 * Mock /api/assistant/* and /api/nav/counts with the backend's URLs, shapes and stream events
 * (start → text… → final, or error). Answers are canned by keyword and match the seeded Acme data;
 * "Are we paying for licences nobody uses?" returns the design board's answer.
 */

/** The sidebar numbers from the design board (= the seeded Acme company). */
export const MOCK_NAV_COUNTS: NavCounts = {
  subscriptions: 86,
  applications: 94,
  vendors: 41,
  contracts: 63,
  licences: 4180,
  people: 4210,
  recommendations: 24,
  approvals: 3,
  execution: 5,
  renewals: 7,
  integrationIssues: 1,
};

const QUESTION_MAX = 500;

/** Links point at the company in the URL the request came from; the mock only knows Acme. */
const SLUG = 'acme';
const href = (screen: string) => `/m/${SLUG}/${screen}`;

interface CannedAnswer {
  title: string;
  /** Sent in pieces, like a model writing. */
  text: string;
  rows?: AnswerRow[];
  basis?: string;
  sources?: Source[];
  suggestions?: string[];
}

const FOLLOW_UPS = [
  'What software are we paying for?',
  'Who is using Adobe Creative Cloud?',
  'What is renewing in the next 60 days?',
  'How much can we save?',
];

export const UNUSED_LICENCES: CannedAnswer = {
  title: 'Are we paying for licences nobody uses?',
  text: 'Yes. 412 seats had no sign-in for 90 days. They cost ₹14.2 L a year. The biggest:',
  rows: [
    { label: 'Zoom Business', detail: '224 seats', value: 380800, valueFormatted: '₹3.8 L' },
    { label: 'Miro Business', detail: '85 seats', value: 221000, valueFormatted: '₹2.2 L' },
    { label: 'DocuSign Business', detail: '38 seats', value: 171000, valueFormatted: '₹1.7 L' },
  ],
  basis: 'vendor usage reports for 86 apps, synced 2 hours ago',
  sources: [{ label: 'See savings ideas', href: href('recommendations') }],
  suggestions: FOLLOW_UPS,
};

const RENEWALS: CannedAnswer = {
  title: 'What is renewing in the next 60 days?',
  text: '12 apps renew in the next 60 days, worth ₹41.2 L a year (4 renew automatically). The soonest:',
  rows: [
    {
      label: 'Slack Enterprise',
      detail: 'renews 7 Dec 2026',
      value: 412000,
      valueFormatted: '₹4.1 L',
    },
    {
      label: 'Figma Enterprise',
      detail: 'renews 12 Dec 2026',
      value: 371000,
      valueFormatted: '₹3.7 L',
    },
    {
      label: 'Okta Enterprise',
      detail: 'renews 16 Dec 2026',
      value: 330000,
      valueFormatted: '₹3.3 L',
    },
  ],
  basis: 'renewal dates of apps and contracts',
  sources: [{ label: 'See renewals', href: href('renewals') }],
  suggestions: ['Are we paying for licences nobody uses?', 'How much can we save?'],
};

const LEAVERS: CannedAnswer = {
  title: 'Who left but still has seats?',
  text: '9 people who left still have 23 paid seats between them, costing ₹2.1 L a year. The most:',
  rows: [
    { label: 'Rohan Mehta', detail: 'left 14 Nov 2026', value: 6, valueFormatted: '6 seats' },
    { label: 'Ananya Iyer', detail: 'left 7 Nov 2026', value: 4, valueFormatted: '4 seats' },
    { label: 'Vikram Shah', detail: 'left 31 Oct 2026', value: 3, valueFormatted: '3 seats' },
  ],
  basis: 'people marked as left, and the app seats still assigned to them',
  sources: [{ label: 'See people', href: href('people') }],
  suggestions: ['Are we paying for licences nobody uses?', 'What is renewing in the next 60 days?'],
};

const SAVINGS: CannedAnswer = {
  title: 'How much can we save?',
  text: 'There are 24 open savings ideas worth ₹35.5 L a year. The largest:',
  rows: [
    { label: 'Reclaim unused Zoom Business seats', value: 266000, valueFormatted: '₹2.7 L' },
    {
      label: 'Consolidate Asana Business with a similar tool',
      value: 257000,
      valueFormatted: '₹2.6 L',
    },
    {
      label: 'Negotiate the Atlassian Enterprise renewal',
      value: 248000,
      valueFormatted: '₹2.5 L',
    },
  ],
  basis: '24 open savings ideas',
  sources: [{ label: 'See savings ideas', href: href('recommendations') }],
  suggestions: [
    'Are we paying for licences nobody uses?',
    'Who left but still has seats?',
    'What is renewing in the next 60 days?',
  ],
};

const FALLBACK: CannedAnswer = {
  title: 'Software spend',
  text: 'Acme Corp pays ₹2.84 Cr a year for 86 apps from 41 vendors. 82% of 4,180 seats are in use, and SpendWise has found ₹38.6 L of savings.',
  rows: [
    { label: 'Yearly software spend', value: 28400000, valueFormatted: '₹2.84 Cr' },
    { label: 'Apps', value: 86, valueFormatted: '86' },
    { label: 'Savings found', value: 3860000, valueFormatted: '₹38.6 L' },
  ],
  basis: 'apps, seats and savings in SpendWise',
  sources: [{ label: 'See overview', href: href('overview') }],
  suggestions: [
    'What software are we paying for?',
    'How much can we save?',
    'Are we paying for licences nobody uses?',
  ],
};

/** Type this question to see the error state. */
export const MOCK_FAIL_QUESTION = 'fail';

function pickAnswer(question: string): CannedAnswer {
  const q = question.toLowerCase();
  if (/\b(left|leaver|still has seats)\b/.test(q)) return LEAVERS;
  if (/licen[cs]e|nobody uses|unused|no sign-in/.test(q)) return UNUSED_LICENCES;
  if (/renew|contracts? end/.test(q)) return RENEWALS;
  if (/save|saving/.test(q)) return SAVINGS;
  return FALLBACK;
}

const errorBody = (status: number, code: string, message: string) =>
  HttpResponse.json({ error: { code, message } }, { status });

// ---- In-memory store -------------------------------------------------------

interface StoredConversation extends ServerConversation {
  updatedAt: string;
}

const conversations = new Map<string, StoredConversation>();
const feedback = new Map<string, Feedback>();
let seq = 0;

const answerMessage = (id: string, a: CannedAnswer): ServerMessage => ({
  id,
  role: 'assistant',
  text: a.text,
  table: a.rows?.length ? { rows: a.rows } : null,
  basis: a.basis ?? null,
  sources: a.sources ?? [],
  suggestions: a.suggestions ?? [],
  helpful: null,
});

const questionMessage = (id: string, text: string): ServerMessage => ({
  id,
  role: 'user',
  text,
  table: null,
  basis: null,
  sources: [],
  suggestions: [],
  helpful: null,
});

function seed() {
  conversations.clear();
  const make = (id: string, updatedAt: string, question: string, answer: CannedAnswer) => {
    conversations.set(id, {
      id,
      title: question,
      updatedAt,
      messages: [questionMessage(`${id}-q1`, question), answerMessage(`${id}-a1`, answer)],
    });
  };
  make('cv_renewals', '2026-12-03T10:15:00Z', 'Which apps renew this month?', RENEWALS);
  make('cv_leavers', '2026-12-01T16:40:00Z', 'Who left but still has seats?', LEAVERS);
  make('cv_savings', '2026-11-27T09:05:00Z', 'How much can we save?', SAVINGS);
}
seed();

export function resetAssistantMock() {
  seed();
  feedback.clear();
  seq = 0;
}

export const getMockFeedback = (messageId: string) => feedback.get(messageId);

// ---- Handlers --------------------------------------------------------------

/** Splits text into short word groups so the answer arrives a little at a time. */
const chunks = (text: string) =>
  text.match(/\S+\s*/g)?.reduce<string[]>((out, word, i) => {
    if (i % 3 === 0) out.push(word);
    else out[out.length - 1] += word;
    return out;
  }, []) ?? [];

function streamAnswer(conversation: StoredConversation, answer: CannedAnswer, isNew: boolean) {
  seq += 1;
  const messageId = `msg_${seq}`;
  const step = env.isTest ? 0 : 40;
  const encoder = new TextEncoder();

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = async (event: string, data: unknown, wait = step) => {
        if (wait) await delay(wait);
        controller.enqueue(encoder.encode(sseFrame(event, data)));
      };
      await send(
        'start',
        { conversationId: conversation.id, messageId, title: conversation.title },
        env.isTest ? 0 : 600,
      );
      for (const delta of chunks(answer.text)) await send('text', { delta });
      const message = answerMessage(messageId, answer);
      await send('final', {
        messageId,
        provider: 'fallback',
        sources: message.sources,
        ...(message.table ? { table: message.table } : {}),
        basis: message.basis,
        suggestions: message.suggestions,
      });
      conversation.messages.push(message);
      conversation.updatedAt = new Date().toISOString();
      if (isNew) conversations.set(conversation.id, conversation);
      controller.close();
    },
  });

  return new HttpResponse(body, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
  });
}

function streamError() {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      await delay(env.isTest ? 0 : 800);
      controller.enqueue(
        encoder.encode(
          sseFrame('error', {
            code: 'ASSISTANT_FAILED',
            message: "SpendWise couldn't answer that just now. Try again.",
          }),
        ),
      );
      controller.close();
    },
  });
  return new HttpResponse(body, { headers: { 'Content-Type': 'text/event-stream' } });
}

export const assistantHandlers = [
  http.get('/api/nav/counts', async () => {
    await delay(env.isTest ? 0 : 300);
    return HttpResponse.json(MOCK_NAV_COUNTS);
  }),

  http.get('/api/assistant/conversations', async () => {
    await delay(env.isTest ? 0 : 400);
    const items = [...conversations.values()]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(({ id, title, updatedAt }) => ({ id, title, updatedAt }));
    return HttpResponse.json<ConversationList>({ items, nextCursor: null });
  }),

  http.get('/api/assistant/conversations/:id', async ({ params }) => {
    await delay(env.isTest ? 0 : 400);
    const c = conversations.get(String(params.id));
    if (!c) return errorBody(404, 'NOT_FOUND', 'Conversation not found');
    const messages = c.messages.map((m) =>
      m.role === 'assistant' ? { ...m, helpful: feedback.get(m.id) ?? null } : m,
    );
    return HttpResponse.json({ id: c.id, title: c.title, updatedAt: c.updatedAt, messages });
  }),

  http.post('/api/assistant/ask', async ({ request }) => {
    const { conversationId, question } = (await request.json()) as AskRequest;
    const text = (question ?? '').trim();
    if (!text || text.length > QUESTION_MAX) {
      return errorBody(
        400,
        'VALIDATION_ERROR',
        `Keep the question under ${QUESTION_MAX} characters`,
      );
    }
    if (text.toLowerCase() === MOCK_FAIL_QUESTION) return streamError();

    const answer = pickAnswer(text);
    const existing = conversationId ? conversations.get(conversationId) : undefined;
    if (conversationId && !existing) return errorBody(404, 'NOT_FOUND', 'Conversation not found');
    seq += 1;
    const conversation: StoredConversation = existing ?? {
      id: `cv_${seq}`,
      title: text.length > 60 ? `${text.slice(0, 59).trimEnd()}…` : text,
      updatedAt: new Date().toISOString(),
      messages: [],
    };
    conversation.messages.push(questionMessage(`q_${seq}`, text));
    return streamAnswer(conversation, answer, !existing);
  }),

  http.post('/api/assistant/feedback', async ({ request }) => {
    const { messageId, helpful } = (await request.json()) as {
      messageId: string;
      helpful: Feedback;
    };
    feedback.set(messageId, helpful);
    return new HttpResponse(null, { status: 204 });
  }),
];
