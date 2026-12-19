import { env } from '../../../config/env';
import { groqMaxTokens } from '../../../lib/ai/providers';
import { sseData } from './sse';
import { retryAfterMs } from '../../../lib/ai/cooldown';
import { LlmError, type ChatTurn, type LlmProvider, type StreamRequest, type ToolCall } from './types';

/*
 * Groq's OpenAI-compatible chat API (no SDK): POST /openai/v1/chat/completions with stream: true.
 * Docs: https://console.groq.com/docs/tool-use
 */

function messages(system: string, turns: ChatTurn[]) {
  const out: Record<string, unknown>[] = [{ role: 'system', content: system }];
  for (const t of turns) {
    if (t.role === 'user') out.push({ role: 'user', content: t.text });
    else if (t.role === 'tool') {
      for (const r of t.results) out.push({ role: 'tool', tool_call_id: r.id, content: JSON.stringify(r.content) });
    } else if ('toolCalls' in t) {
      out.push({
        role: 'assistant',
        content: null,
        tool_calls: t.toolCalls.map((c) => ({
          id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) },
        })),
      });
    } else out.push({ role: 'assistant', content: t.text });
  }
  return out;
}

export const groq: LlmProvider = {
  name: 'groq',
  configured: () => Boolean(env.GROQ_API_KEY),

  async stream({ system, turns, tools, signal, onText, onActivity }: StreamRequest) {
    const url = `${env.GROQ_BASE_URL.replace(/\/$/, '')}/openai/v1/chat/completions`;
    const body = {
      model: env.GROQ_MODEL,
      messages: messages(system, turns),
      ...(tools.length
        ? {
            tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })),
            tool_choice: 'auto',
          }
        : {}),
      stream: true,
      temperature: 0.2,
      // Answers are one or two sentences; see groqMaxTokens for why the limit isn't set higher.
      max_tokens: groqMaxTokens(env.GROQ_MODEL, 512),
    };

    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.GROQ_API_KEY ?? ''}` },
        body: JSON.stringify(body),
        signal,
      });
    } catch (e) {
      throw new LlmError('groq', `request failed: ${(e as Error).name}`);
    }
    onActivity();
    if (!res.ok || !res.body) {
      const body = await res.text().catch(() => '');
      const detail = body.slice(0, 200);
      throw new LlmError('groq', `HTTP ${res.status} ${detail}`, res.status, res.status === 429 ? retryAfterMs(res.headers, body) : undefined);
    }

    // Tool calls arrive in pieces, keyed by index: the id and name first, then the JSON arguments.
    const partial = new Map<number, { id: string; name: string; args: string }>();
    for await (const data of sseData(res.body, onActivity)) {
      if (data.trim() === '[DONE]') break;
      let chunk: {
        error?: { message?: string };
        choices?: {
          delta?: {
            content?: string | null;
            tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[];
          };
        }[];
      };
      try {
        chunk = JSON.parse(data);
      } catch {
        throw new LlmError('groq', 'bad JSON in stream');
      }
      if (chunk.error) throw new LlmError('groq', chunk.error.message ?? 'stream error');
      const delta = chunk.choices?.[0]?.delta;
      if (delta?.content) onText(delta.content);
      for (const tc of delta?.tool_calls ?? []) {
        const cur = partial.get(tc.index) ?? { id: '', name: '', args: '' };
        if (tc.id) cur.id = tc.id;
        if (tc.function?.name) cur.name += tc.function.name;
        if (tc.function?.arguments) cur.args += tc.function.arguments;
        partial.set(tc.index, cur);
      }
    }

    const toolCalls: ToolCall[] = [...partial.entries()]
      .sort(([a], [b]) => a - b)
      .map(([i, c]) => {
        let args: unknown = {};
        try {
          args = c.args ? JSON.parse(c.args) : {};
        } catch {
          args = {}; // the tool's own validation will report what is missing
        }
        return { id: c.id || `call_${i}`, name: c.name, args };
      });
    return { toolCalls };
  },
};
