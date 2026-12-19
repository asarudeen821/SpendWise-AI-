import { env } from '../../../config/env';
import { logger } from '../../../lib/logger';
import type { AssistantProvider } from '../../../models/AssistantMessage';
import { mentionsOtherCompany, routeQuestion } from '../fallback';
import { systemPrompt } from '../prompt';
import type { TenantDb } from '../../../lib/tenant';
import { runTool, TOOL_DECLARATIONS, type ToolContext, type ToolDisplay } from '../tools';
import { unknownNumbers } from '../verify';
import { coolDown, DEFAULT_COOLDOWN_MS, isCooling } from '../../../lib/ai/cooldown';
import { gemini } from './gemini';
import { groq } from './groq';
import { LlmError, type ChatTurn, type LlmProvider } from './types';

/** Gemini first (free tier), Groq as the backup. */
export const PROVIDERS: LlmProvider[] = [gemini, groq];

/** The model may call tools this many times before it must answer in text. */
const MAX_TOOL_ROUNDS = 3;

export interface AnswerContext extends Omit<ToolContext, 'db'> {
  /**
   * Runs one tool call in its own short, company-scoped transaction. An answer can take tens of seconds
   * (two models, several tool rounds), so no database connection is held while a model is thinking.
   */
  withDb: <T>(fn: (db: TenantDb) => Promise<T>) => Promise<T>;
  /** Names of the person's other companies, so the fallback can say "I can only see …". */
  otherCompanies: string[];
}

export interface AnswerRequest {
  ctx: AnswerContext;
  question: string;
  /** Earlier messages in this conversation, oldest first (text only). */
  history: { role: 'user' | 'assistant'; text: string }[];
  signal: AbortSignal;
  onText: (delta: string) => void;
}

export interface AnswerResult {
  text: string;
  provider: AssistantProvider;
  display: ToolDisplay | null;
  tools: string[];
  /** The answer quotes a number found in no tool result, the question or the prompt (see ../verify). */
  unverified: boolean;
  /** Why each model was skipped, e.g. ["gemini: HTTP 500"]. Never includes the question. */
  skipped: string[];
}

/** A model failed after part of the answer had already been streamed: it can't be swapped quietly. */
export class AnswerInterrupted extends Error {
  constructor(public readonly partial: string, public readonly provider: AssistantProvider) {
    super('The answer stopped part-way');
    this.name = 'AnswerInterrupted';
  }
}

/** A tool or database error; not the model's fault, so no other model is tried. */
class ToolFailure extends Error {}

const isAbort = (e: unknown) => e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError');

/**
 * An abort signal that fires when the client goes away, or when nothing has arrived from the model
 * for LLM_TIMEOUT_MS. `touch()` resets the idle timer.
 */
function idleSignal(client: AbortSignal) {
  const idle = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => idle.abort(new LlmError('timeout', `no response for ${env.LLM_TIMEOUT_MS} ms`)), env.LLM_TIMEOUT_MS);
  };
  touch();
  return {
    signal: AbortSignal.any([client, idle.signal]),
    touch,
    timedOut: () => idle.signal.aborted,
    stop: () => clearTimeout(timer),
  };
}

type AnswerState = { text: string; display: ToolDisplay | null; tools: string[]; known: unknown[] };

async function askModel(provider: LlmProvider, req: AnswerRequest, state: AnswerState) {
  const turns: ChatTurn[] = [...req.history.map((h) => ({ role: h.role, text: h.text }) as ChatTurn), { role: 'user', text: req.question }];
  const system = systemPrompt(req.ctx.company.name);
  // Earlier answers in this conversation may be quoted again in a follow-up.
  state.known.push(system, req.question, ...req.history.map((h) => h.text));

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round += 1) {
    const idle = idleSignal(req.signal);
    let result: { toolCalls: { id: string; name: string; args: unknown; raw?: unknown }[] };
    try {
      result = await provider.stream({
        system,
        turns,
        tools: round < MAX_TOOL_ROUNDS ? TOOL_DECLARATIONS : [],
        signal: idle.signal,
        onActivity: idle.touch,
        onText: (delta) => {
          idle.touch();
          state.text += delta;
          req.onText(delta);
        },
      });
    } catch (e) {
      if (req.signal.aborted) throw e;
      if (idle.timedOut()) throw new LlmError(provider.name, 'timed out');
      throw e instanceof LlmError ? e : new LlmError(provider.name, isAbort(e) ? 'aborted' : (e as Error).message);
    } finally {
      idle.stop();
    }

    if (result.toolCalls.length === 0) {
      if (!state.text.trim()) throw new LlmError(provider.name, 'empty answer');
      return;
    }

    turns.push({ role: 'assistant', toolCalls: result.toolCalls });
    const results: { id: string; name: string; content: unknown }[] = [];
    for (const call of result.toolCalls) {
      let run: Awaited<ReturnType<typeof runTool>>;
      try {
        run = await req.ctx.withDb((db) => runTool({ ...req.ctx, db }, call.name, call.args));
      } catch (e) {
        throw new ToolFailure((e as Error).message);
      }
      state.tools.push(call.name);
      if (run.ok) {
        results.push({ id: call.id, name: call.name, content: run.output.forModel });
        state.known.push(run.output.forModel);
        if (run.output.display.rows.length || run.output.display.basis) state.display = run.output.display;
        else state.display ??= run.output.display;
      } else {
        results.push({ id: call.id, name: call.name, content: { error: run.error } });
      }
    }
    turns.push({ role: 'tool', results });
  }
  throw new LlmError(provider.name, 'too many tool rounds');
}

/** Stream a canned sentence a few words at a time, so the screen behaves the same as with a model. */
async function streamText(text: string, onText: (d: string) => void, signal: AbortSignal) {
  const pieces = text.match(/\S+\s*/g) ?? [];
  for (let i = 0; i < pieces.length; i += 3) {
    if (signal.aborted) return;
    onText(pieces.slice(i, i + 3).join(''));
    await new Promise((r) => setImmediate(r));
  }
}

async function keywordAnswer(req: AnswerRequest, skipped: string[]): Promise<AnswerResult> {
  const { ctx } = req;
  const other = mentionsOtherCompany(req.question, ctx.otherCompanies);
  if (other) {
    const text = `I can only see ${ctx.company.name}'s data here. To ask about ${other}, switch to that company first.`;
    await streamText(text, req.onText, req.signal);
    return { text, provider: 'fallback', display: null, tools: [], skipped, unverified: false };
  }
  const routed = routeQuestion(req.question);
  const run = await ctx.withDb((db) => runTool({ ...ctx, db }, routed.tool, routed.args));
  if (!run.ok) throw new ToolFailure(run.error);
  await streamText(run.output.answer, req.onText, req.signal);
  return { text: run.output.answer, provider: 'fallback', display: run.output.display, tools: [routed.tool], skipped, unverified: false };
}

/**
 * Answer one question: Gemini, then Groq, then the keyword router.
 * A model is only swapped while nothing has been streamed yet; after that a failure is an
 * AnswerInterrupted, so the person never sees two half-answers glued together.
 */
export async function answerQuestion(req: AnswerRequest): Promise<AnswerResult> {
  const skipped: string[] = [];
  for (const provider of PROVIDERS) {
    if (!provider.configured()) {
      skipped.push(`${provider.name}: no key`);
      continue;
    }
    // Rate-limited a moment ago (here, or by a brief or a contract reading): don't spend a round trip on it.
    if (isCooling(provider.name)) {
      skipped.push(`${provider.name}: cooling down after a rate limit`);
      continue;
    }
    const state: AnswerState = { text: '', display: null, tools: [], known: [] };
    try {
      await askModel(provider, req, state);
      const unknown = unknownNumbers(state.text, state.known);
      if (unknown.length) logger.warn({ provider: provider.name, count: unknown.length }, 'assistant answer has numbers no tool returned');
      return { text: state.text, provider: provider.name, display: state.display, tools: state.tools, skipped, unverified: unknown.length > 0 };
    } catch (e) {
      if (e instanceof LlmError && e.status === 429) coolDown(provider.name, e.retryAfterMs ?? DEFAULT_COOLDOWN_MS);
      if (req.signal.aborted) throw e;
      if (state.text) throw new AnswerInterrupted(state.text, provider.name);
      if (e instanceof ToolFailure) throw e;
      const reason = e instanceof LlmError ? e.message : (e as Error).name;
      skipped.push(`${provider.name}: ${reason}`);
      logger.warn({ provider: provider.name, status: e instanceof LlmError ? e.status : undefined, reason }, 'assistant model failed; trying the next one');
    }
  }
  return keywordAnswer(req, skipped);
}
