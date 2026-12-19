import { http, HttpResponse } from 'msw';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { ask, StreamError } from './assistant';
import { readEvents, sseFrame } from './sse';

/** A Response whose body arrives in the given pieces. */
function streamOf(pieces: string[]) {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        pieces.forEach((p) => controller.enqueue(encoder.encode(p)));
        controller.close();
      },
    }),
  );
}

async function collect(res: Response) {
  const out = [];
  for await (const e of readEvents(res)) out.push(e);
  return out;
}

describe('readEvents', () => {
  it('joins an event split across chunks, mid-line', async () => {
    const frame = sseFrame('text', { delta: 'Yes. 412 seats' });
    const events = await collect(
      streamOf([frame.slice(0, 9), frame.slice(9, 20), frame.slice(20)]),
    );
    expect(events).toEqual([{ event: 'text', data: '{"delta":"Yes. 412 seats"}' }]);
  });

  it('joins multi-line data, skips comments, and handles CRLF', async () => {
    const events = await collect(
      streamOf([
        ': keep-alive\r\n\r\nevent: note\r\ndata: one\r\ndata: two\r\n\r\ndata: plain\n\n',
      ]),
    );
    expect(events).toEqual([
      { event: 'note', data: 'one\ntwo' },
      { event: 'message', data: 'plain' },
    ]);
  });
});

describe('ask stream', () => {
  beforeEach(() => {
    const dev = mockAccounts['dev@consultant.app']!;
    session.signIn({ accessToken: 't', user: dev.user, memberships: dev.memberships });
  });

  const run = async () => {
    const seen: string[] = [];
    for await (const e of ask({ question: 'hi' }, new AbortController().signal)) seen.push(e.event);
    return seen;
  };

  it('reads start → text → final and stops after final', async () => {
    server.use(
      http.post(
        '/api/assistant/ask',
        () =>
          new HttpResponse(
            sseFrame('start', { conversationId: 'c', messageId: 'm', title: 't' }) +
              sseFrame('text', { delta: 'Yes.' }) +
              sseFrame('final', {
                sources: [{ label: 'See renewals', href: '/m/acme/renewals' }],
                table: { rows: [{ label: 'Zoom', value: 380800, valueFormatted: '₹3.8 L' }] },
                basis: null,
                suggestions: [],
                provider: 'gemini',
              }) +
              sseFrame('text', { delta: 'ignored' }),
            { headers: { 'Content-Type': 'text/event-stream' } },
          ),
      ),
    );
    expect(await run()).toEqual(['start', 'text', 'final']);
  });

  it('fails when the stream ends without "final"', async () => {
    server.use(
      http.post(
        '/api/assistant/ask',
        () =>
          new HttpResponse(sseFrame('text', { delta: 'Half an ans' }), {
            headers: { 'Content-Type': 'text/event-stream' },
          }),
      ),
    );
    await expect(run()).rejects.toBeInstanceOf(StreamError);
  });

  it('ignores unknown events and rejects malformed known ones', async () => {
    server.use(
      http.post(
        '/api/assistant/ask',
        () =>
          new HttpResponse(sseFrame('ping', {}) + sseFrame('text', { delta: 5 }), {
            headers: { 'Content-Type': 'text/event-stream' },
          }),
      ),
    );
    await expect(run()).rejects.toThrow('Bad "text" event');
  });

  it('turns a JSON error response into an ApiError', async () => {
    server.use(
      http.post('/api/assistant/ask', () =>
        HttpResponse.json({ error: { code: 'VALIDATION', message: 'Too long' } }, { status: 400 }),
      ),
    );
    await expect(run()).rejects.toMatchObject({ status: 400, code: 'VALIDATION' });
  });
});
