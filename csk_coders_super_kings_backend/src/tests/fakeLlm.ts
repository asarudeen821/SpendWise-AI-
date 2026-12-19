import http from 'http';
import type { AddressInfo } from 'net';

/** One scripted model reply. */
export type Step =
  | { call: { name: string; args?: Record<string, unknown> } }
  | { text: string }
  | { status: number }
  | { hang: true };

export interface Recorded {
  provider: 'gemini' | 'groq';
  path: string;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
}

/**
 * A local stand-in for Gemini and Groq that streams their real SSE formats.
 * Each request takes the next step from that provider's script; an empty script answers 500.
 */
export async function startFakeLlm() {
  const script = { gemini: [] as Step[], groq: [] as Step[] };
  const requests: Recorded[] = [];
  const open = new Set<http.ServerResponse>();

  const sse = (res: http.ServerResponse, chunks: unknown[], done = false) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`);
    if (done) res.write('data: [DONE]\n\n');
    res.end();
  };

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const provider = req.url?.includes('/openai/') ? 'groq' : 'gemini';
      requests.push({ provider, path: req.url ?? '', headers: req.headers, body: raw ? JSON.parse(raw) : {} });
      const step = script[provider].shift() ?? { status: 500 };

      if ('status' in step) {
        res.writeHead(step.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'scripted failure' } }));
        return;
      }
      if ('hang' in step) {
        open.add(res);
        res.on('close', () => open.delete(res));
        return;
      }
      if (provider === 'gemini') {
        if ('call' in step) {
          sse(res, [{ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: step.call.name, args: step.call.args ?? {} } }] } }] }]);
        } else {
          const half = Math.ceil(step.text.length / 2);
          sse(res, [step.text.slice(0, half), step.text.slice(half)].map((t) => ({ candidates: [{ content: { role: 'model', parts: [{ text: t }] } }] })));
        }
        return;
      }
      if ('call' in step) {
        const args = JSON.stringify(step.call.args ?? {});
        sse(res, [
          { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: step.call.name, arguments: '' } }] } }] },
          { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args.slice(0, 3) } }] } }] },
          { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args.slice(3) } }] } }] },
        ], true);
      } else {
        sse(res, [{ choices: [{ delta: { role: 'assistant', content: step.text } }] }], true);
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    url,
    script,
    requests,
    reset() {
      script.gemini.length = 0;
      script.groq.length = 0;
      requests.length = 0;
    },
    async close() {
      for (const r of open) r.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
