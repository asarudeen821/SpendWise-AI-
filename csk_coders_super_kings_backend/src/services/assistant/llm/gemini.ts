import { env } from '../../../config/env';
import { thinkingOff } from '../../../lib/ai/providers';
import { sseData } from './sse';
import { retryAfterMs } from '../../../lib/ai/cooldown';
import { LlmError, type ChatTurn, type LlmProvider, type StreamRequest, type ToolCall, type ToolDeclaration } from './types';

/*
 * Google Gemini over REST (no SDK): POST /v1beta/models/{model}:streamGenerateContent?alt=sse
 * Docs: https://ai.google.dev/api/generate-content and https://ai.google.dev/gemini-api/docs/function-calling
 */

type Part = Record<string, unknown>;

function contents(turns: ChatTurn[]) {
  return turns.map((t) => {
    if (t.role === 'user') return { role: 'user', parts: [{ text: t.text }] };
    if (t.role === 'tool') {
      return {
        role: 'user',
        parts: t.results.map((r) => ({ functionResponse: { name: r.name, response: { result: r.content } } })),
      };
    }
    if ('toolCalls' in t) {
      // Echo the model's own parts back (keeps any thought signature it attached)
      return { role: 'model', parts: t.toolCalls.map((c) => (c.raw as Part) ?? { functionCall: { name: c.name, args: c.args } }) };
    }
    return { role: 'model', parts: [{ text: t.text }] };
  });
}

/** Gemini rejects an OBJECT schema with no properties, so tools without arguments send none. */
function declarations(tools: ToolDeclaration[]) {
  return tools.map((t) => {
    const props = (t.parameters.properties ?? {}) as Record<string, unknown>;
    return Object.keys(props).length
      ? { name: t.name, description: t.description, parameters: t.parameters }
      : { name: t.name, description: t.description };
  });
}

export const gemini: LlmProvider = {
  name: 'gemini',
  configured: () => Boolean(env.GEMINI_API_KEY),

  async stream({ system, turns, tools, signal, onText, onActivity }: StreamRequest) {
    const model = env.GEMINI_MODEL;
    const url = `${env.GEMINI_BASE_URL.replace(/\/$/, '')}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: contents(turns),
      ...(tools.length
        ? { tools: [{ functionDeclarations: declarations(tools) }], toolConfig: { functionCallingConfig: { mode: 'AUTO' } } }
        : {}),
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 1024,
        // Flash models answer faster with thinking off (keeps us inside the 8 s budget).
        ...thinkingOff(model),
      },
    };

    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY ?? '' },
        body: JSON.stringify(body),
        signal,
      });
    } catch (e) {
      throw new LlmError('gemini', `request failed: ${(e as Error).name}`);
    }
    onActivity();
    if (!res.ok || !res.body) {
      const body = await res.text().catch(() => '');
      const detail = body.slice(0, 200);
      throw new LlmError('gemini', `HTTP ${res.status} ${detail}`, res.status, res.status === 429 ? retryAfterMs(res.headers, body) : undefined);
    }

    const toolCalls: ToolCall[] = [];
    for await (const data of sseData(res.body, onActivity)) {
      let chunk: {
        error?: { message?: string };
        promptFeedback?: { blockReason?: string };
        candidates?: { content?: { parts?: Part[] }; finishReason?: string }[];
      };
      try {
        chunk = JSON.parse(data);
      } catch {
        throw new LlmError('gemini', 'bad JSON in stream');
      }
      if (chunk.error) throw new LlmError('gemini', chunk.error.message ?? 'stream error');
      if (chunk.promptFeedback?.blockReason) throw new LlmError('gemini', `blocked: ${chunk.promptFeedback.blockReason}`);
      for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
        if (typeof part.text === 'string' && !part.thought && part.text) onText(part.text);
        const call = part.functionCall as { name?: string; args?: unknown } | undefined;
        if (call?.name) toolCalls.push({ id: `g${toolCalls.length + 1}`, name: call.name, args: call.args ?? {}, raw: part });
      }
    }
    return { toolCalls };
  },
};
