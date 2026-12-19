/**
 * The two hosted models, called with plain fetch (no SDKs). Each returns the text or throws.
 * API keys go in headers only; they are never logged or put in an error message.
 */

import { retryAfterMs } from './cooldown';

export interface Prompt {
  system: string;
  user: string;
  maxTokens: number;
}

export interface ProviderCall {
  apiKey: string;
  model: string;
  timeoutMs: number;
  /** Defaults to the public API; GEMINI_BASE_URL / GROQ_BASE_URL can point elsewhere (a proxy, or a fake in tests). */
  baseUrl?: string;
  /** Cancels the call when the caller stops waiting. Combined with timeoutMs. */
  signal?: AbortSignal;
}

export class ProviderError extends Error {
  constructor(
    public provider: string,
    public reason: string,
    /** On a 429: how long the provider asked us to wait, when it said. */
    public retryAfterMs?: number,
  ) {
    super(`${provider}: ${reason}`);
  }
}

async function post(provider: string, url: string, headers: Record<string, string>, body: unknown, timeoutMs: number, signal?: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    if (signal?.aborted) throw new ProviderError(provider, 'aborted');
    const name = (e as Error).name;
    throw new ProviderError(provider, name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network');
  }
  // 429 = free-tier rate limit (with how long to wait, when the provider says); any non-2xx moves on to the
  // next provider.
  if (res.status === 429) {
    const text = await res.text().catch(() => '');
    throw new ProviderError(provider, 'http 429', retryAfterMs(res.headers, text));
  }
  if (!res.ok) throw new ProviderError(provider, `http ${res.status}`);
  try {
    return (await res.json()) as unknown;
  } catch {
    throw new ProviderError(provider, 'bad json');
  }
}

/**
 * Turns thinking (nearly) off for Flash models, so short answers come back fast and inside the timeouts.
 * Gemini 3 and later take `thinkingLevel` (some, like 3.5-flash-lite, refuse `thinkingBudget` with a 400);
 * Gemini 2.x takes `thinkingBudget: 0`. Other models keep their default.
 */
export function thinkingOff(model: string): { thinkingConfig?: Record<string, unknown> } {
  if (!/flash/i.test(model)) return {};
  const major = Number(model.match(/gemini-(\d+)/i)?.[1] ?? NaN);
  if (major >= 3 || /latest/i.test(model)) return { thinkingConfig: { thinkingLevel: 'minimal' } };
  return { thinkingConfig: { thinkingBudget: 0 } };
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
}

/** Google Gemini, generateContent. https://ai.google.dev/api/generate-content */
export async function callGemini(p: Prompt, c: ProviderCall): Promise<string> {
  const base = (c.baseUrl ?? 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
  const url = `${base}/v1beta/models/${encodeURIComponent(c.model)}:generateContent`;
  const data = (await post(
    'gemini',
    url,
    { 'x-goog-api-key': c.apiKey },
    {
      systemInstruction: { parts: [{ text: p.system }] },
      contents: [{ role: 'user', parts: [{ text: p.user }] }],
      // Thinking models spend output tokens on reasoning first, so leave generous room. Flash models
      // answer a one-line brief well without it, and much faster (thinking can run past AI_TIMEOUT_MS).
      // Same setting as Ask SpendWise (services/assistant/llm/gemini.ts).
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: Math.max(p.maxTokens, 1024),
        ...thinkingOff(c.model),
      },
    },
    c.timeoutMs,
    c.signal,
  )) as GeminiResponse;
  const text = data.candidates?.[0]?.content?.parts?.map((x) => x.text ?? '').join('') ?? '';
  if (!text.trim()) throw new ProviderError('gemini', 'empty');
  return text;
}

/**
 * The output limit to ask Groq for. Reasoning models (openai/gpt-oss-*, deepseek-r1, ...) think before they
 * answer, so a small limit is spent on thinking and the answer comes back empty: they get at least 1024.
 * Other models get what was asked: Groq counts the requested limit against the per-minute token quota
 * (8,000 for qwen/qwen3.8-27b on the free tier), so a needlessly high one means fewer calls a minute.
 */
export function groqMaxTokens(model: string, wanted: number): number {
  return /gpt-oss|reason|\br1\b|qwq/i.test(model) ? Math.max(wanted, 1024) : wanted;
}

interface ChatResponse {
  choices?: { message?: { content?: string } }[];
}

/** Groq, OpenAI-compatible chat completions. https://console.groq.com/docs/api-reference */
export async function callGroq(p: Prompt, c: ProviderCall): Promise<string> {
  const data = (await post(
    'groq',
    `${(c.baseUrl ?? 'https://api.groq.com').replace(/\/$/, '')}/openai/v1/chat/completions`,
    { Authorization: `Bearer ${c.apiKey}` },
    {
      model: c.model,
      temperature: 0.3,
      max_tokens: groqMaxTokens(c.model, p.maxTokens),
      messages: [
        { role: 'system', content: p.system },
        { role: 'user', content: p.user },
      ],
    },
    c.timeoutMs,
    c.signal,
  )) as ChatResponse;
  const text = data.choices?.[0]?.message?.content ?? '';
  if (!text.trim()) throw new ProviderError('groq', 'empty');
  return text;
}
