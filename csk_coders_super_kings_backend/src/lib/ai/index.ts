import { env } from '../../config/env';
import { logger } from '../logger';
import { coolDown, DEFAULT_COOLDOWN_MS, isCooling, retryAfterMs } from './cooldown';
import { callGemini, callGroq, ProviderError, thinkingOff, type Prompt, type ProviderCall } from './providers';

export type AiSource = 'gemini' | 'groq' | 'rules';

export interface AiConfig {
  gemini?: ProviderCall;
  groq?: ProviderCall;
}

/** From env: a provider is only tried when its key is set. */
export function aiConfigFromEnv(): AiConfig {
  const timeoutMs = env.AI_TIMEOUT_MS;
  return {
    gemini: env.GEMINI_API_KEY ? { apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL, timeoutMs, baseUrl: env.GEMINI_BASE_URL } : undefined,
    groq: env.GROQ_API_KEY ? { apiKey: env.GROQ_API_KEY, model: env.GROQ_MODEL, timeoutMs, baseUrl: env.GROQ_BASE_URL } : undefined,
  };
}

export interface GenerateRequest {
  prompt: Prompt;
  /** Used when every provider fails or is not configured. Must never throw. */
  fallback: () => string;
  /** Reject an answer (e.g. it mentions a number that is not in the facts); the next provider is tried. */
  accept?: (text: string) => boolean;
  maxChars?: number;
  /** Stops waiting: the call in flight is cancelled and the fallback is used. */
  signal?: AbortSignal;
}

/** Puts the caller's signal on a provider's settings. */
const withSignal = (call: ProviderCall, signal?: AbortSignal): ProviderCall => (signal ? { ...call, signal } : call);

/** One line of plain text: no markdown, no wrapping quotes, no line breaks. */
export function cleanText(raw: string, maxChars = 320): string {
  let t = raw
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'“‘]+|["'”’]+$/g, '')
    .trim();
  if (t.length > maxChars) {
    const cut = t.slice(0, maxChars);
    const lastStop = cut.lastIndexOf('. ');
    t = lastStop > 40 ? cut.slice(0, lastStop + 1) : `${cut.trimEnd()}…`;
  }
  return t;
}

export interface ModelCheck {
  provider: 'gemini' | 'groq';
  model: string;
  /** true: it answers. false: the provider says the model is gone or the key is refused. null: couldn't tell (busy, offline). */
  ok: boolean | null;
  detail: string;
}

/**
 * Asks each configured provider whether its model still works. Providers retire models (Google stopped
 * gemini-2.5-flash for new keys, Groq dropped llama-3.3-70b-versatile), and then every call quietly falls
 * back to rules. Groq: its free model list. Gemini: a 1-token request, because Google keeps listing a model
 * it refuses to new keys. Never throws; the key never appears in `detail`.
 */
export async function checkAiModels(config: AiConfig = aiConfigFromEnv()): Promise<ModelCheck[]> {
  const out: ModelCheck[] = [];
  const get = async (url: string, init: RequestInit) => {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
    } catch {
      return null;
    }
  };
  if (config.groq) {
    const { model, apiKey, baseUrl } = config.groq;
    const res = await get(`${(baseUrl ?? 'https://api.groq.com').replace(/\/$/, '')}/openai/v1/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
    if (!res) out.push({ provider: 'groq', model, ok: null, detail: 'no answer from Groq' });
    else if (res.status === 401 || res.status === 403) out.push({ provider: 'groq', model, ok: false, detail: `the key was refused (HTTP ${res.status})` });
    else if (!res.ok) out.push({ provider: 'groq', model, ok: null, detail: `HTTP ${res.status}` });
    else {
      const ids = (((await res.json().catch(() => ({}))) as { data?: { id?: string }[] }).data ?? []).map((m) => m.id);
      out.push(ids.includes(model) ? { provider: 'groq', model, ok: true, detail: 'listed' } : { provider: 'groq', model, ok: false, detail: 'Groq no longer offers this model' });
    }
  }
  if (config.gemini) {
    const { model, apiKey, baseUrl } = config.gemini;
    const res = await get(`${(baseUrl ?? 'https://generativelanguage.googleapis.com').replace(/\/$/, '')}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'ok' }] }], generationConfig: { maxOutputTokens: 1, ...thinkingOff(model) } }),
    });
    if (!res) out.push({ provider: 'gemini', model, ok: null, detail: 'no answer from Google' });
    else if (res.ok) out.push({ provider: 'gemini', model, ok: true, detail: 'answers' });
    else if ([400, 401, 403, 404].includes(res.status)) {
      const msg = (((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? '').slice(0, 160);
      out.push({ provider: 'gemini', model, ok: false, detail: `HTTP ${res.status}${msg ? `: ${msg}` : ''}` });
    } else {
      if (res.status === 429) {
        // E.g. the daily free quota is used up: don't try Gemini on every call until it resets.
        coolDown('gemini', retryAfterMs(res.headers, await res.text().catch(() => '')) ?? DEFAULT_COOLDOWN_MS);
      }
      out.push({ provider: 'gemini', model, ok: null, detail: `HTTP ${res.status} (busy or rate-limited; not a model problem)` });
    }
  }
  return out;
}

/** True when at least one hosted model has a key. */
export function aiConfigured(config: AiConfig = aiConfigFromEnv()): boolean {
  return Boolean(config.gemini || config.groq);
}

/** A provider error's reason; a 429 also puts the provider on cooldown for as long as it asked. */
function noteFailure(source: Exclude<AiSource, 'rules'>, e: unknown): string {
  const reason = e instanceof ProviderError ? e.reason : 'error';
  if (reason === 'http 429') coolDown(source, (e as ProviderError).retryAfterMs ?? DEFAULT_COOLDOWN_MS);
  return reason;
}

/**
 * Gemini first, then Groq, then the fixed template. Never throws. A provider cooling down after a 429 is
 * skipped without a call (see ./cooldown).
 * `rateLimited` is true when nothing answered and at least one provider was rate-limited (or cooling down),
 * so a caller making many calls can stop starting new ones. A 429 from Gemini followed by a good Groq
 * answer is not rateLimited: the backup is working.
 */
export async function generateText(req: GenerateRequest, config: AiConfig = aiConfigFromEnv()) {
  const attempts: [Exclude<AiSource, 'rules'>, ProviderCall | undefined, typeof callGemini][] = [
    ['gemini', config.gemini, callGemini],
    ['groq', config.groq, callGroq],
  ];
  let limited = false;
  for (const [source, call, fn] of attempts) {
    if (!call) continue;
    if (req.signal?.aborted) break;
    if (isCooling(source)) {
      limited = true;
      continue;
    }
    try {
      const text = cleanText(await fn(req.prompt, withSignal(call, req.signal)), req.maxChars);
      if (text && (req.accept?.(text) ?? true)) return { text, source, rateLimited: false } as const;
      logger.warn({ provider: source, reason: 'rejected' }, 'AI answer rejected, trying the next provider');
    } catch (e) {
      const reason = noteFailure(source, e);
      if (reason === 'http 429') limited = true;
      if (reason === 'aborted') break;
      logger.warn({ provider: source, reason }, 'AI provider failed, trying the next one');
    }
  }
  return { text: req.fallback(), source: 'rules' as const, rateLimited: limited };
}

export interface GenerateJsonRequest<T> {
  prompt: Prompt;
  /** Checks the parsed answer; an answer that fails it is treated like a failed call. */
  parse: (data: unknown) => T | null;
  /** Used when every provider fails or is not configured. Must never throw. */
  fallback: () => T;
}

/** The JSON object in a model's answer: a ```json fence and any words around the object are dropped. */
export function jsonFromAnswer(raw: string): unknown {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const text = (fenced ? fenced[1] : raw).trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

/**
 * Like generateText, for answers that are a JSON object: Gemini first, then Groq, then the fallback.
 * The answer is not passed through cleanText (that makes one short line), so the object stays whole.
 * Never throws. The prompt and the answer are never logged.
 */
export async function generateJson<T>(req: GenerateJsonRequest<T>, config: AiConfig = aiConfigFromEnv()) {
  const attempts: [Exclude<AiSource, 'rules'>, ProviderCall | undefined, typeof callGemini][] = [
    ['gemini', config.gemini, callGemini],
    ['groq', config.groq, callGroq],
  ];
  for (const [source, call, fn] of attempts) {
    if (!call || isCooling(source)) continue;
    try {
      const data = req.parse(jsonFromAnswer(await fn(req.prompt, call)));
      if (data !== null) return { data, source } as const;
      logger.warn({ provider: source, reason: 'rejected' }, 'AI answer was not the JSON asked for, trying the next provider');
    } catch (e) {
      const reason = noteFailure(source, e);
      logger.warn({ provider: source, reason }, 'AI provider failed, trying the next one');
    }
  }
  return { data: req.fallback(), source: 'rules' as const };
}
