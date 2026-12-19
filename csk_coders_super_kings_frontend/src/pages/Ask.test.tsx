import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { sseFrame } from '@/api/sse';
import { Toaster } from '@/components/ui/sonner';
import { createQueryClient } from '@/lib/queryClient';
import { session } from '@/lib/session';
import { getMockFeedback } from '@/mocks/assistant';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { routes } from '@/router';

const dev = mockAccounts['dev@consultant.app']!;
const BOARD_QUESTION = 'Are we paying for licences nobody uses?';

function renderAsk(path = '/m/acme/ask') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  );
  return { router, user: userEvent.setup() };
}

const questionBox = () => screen.getByRole('textbox', { name: 'Ask SpendWise a question' });
const askButton = () => screen.getByRole('button', { name: 'Ask' });
const answers = () => screen.queryAllByRole('article', { name: 'SpendWise answer' });

/** An /ask handler that holds the answer back until release() is called. */
function heldAnswer() {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.post('/api/assistant/ask', () => {
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        async start(c) {
          c.enqueue(
            encoder.encode(
              sseFrame('start', { conversationId: 'cv_held', messageId: 'm_held', title: 'Held' }),
            ),
          );
          await gate;
          c.enqueue(
            encoder.encode(
              sseFrame('text', { delta: 'Here it is.' }) +
                sseFrame('final', { sources: [], suggestions: [] }),
            ),
          );
          c.close();
        },
      });
      return new HttpResponse(body, { headers: { 'Content-Type': 'text/event-stream' } });
    }),
  );
  return () => release();
}

describe('Ask SpendWise', () => {
  beforeEach(() => {
    session.signIn({ accessToken: 't', user: dev.user, memberships: dev.memberships });
  });

  it('greets by first name with 6 suggested questions and lists past conversations', async () => {
    renderAsk();

    expect(
      await screen.findByRole('heading', { name: 'Ask SpendWise', level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Answers use only Acme Corp's data/)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'What would you like to know, Dev?' }),
    ).toBeInTheDocument();
    const chips = within(screen.getByRole('list', { name: 'Suggested questions' })).getAllByRole(
      'button',
    );
    expect(chips).toHaveLength(6);
    expect(chips[0]).toHaveTextContent('Which apps renew this month?');
    expect(chips[1]).toHaveTextContent('Who left but still has seats?');

    const history = screen.getByRole('complementary', { name: 'Past conversations' });
    expect(
      await within(history).findByRole('link', { name: /Which apps renew this month/ }),
    ).toBeInTheDocument();
    expect(within(history).getAllByRole('link')).toHaveLength(3);
    expect(document.title).toBe('Ask SpendWise · Acme Corp · SpendWise AI');
  });

  it("streams the board's answer: text, rows, basis, source link, feedback and follow-ups", async () => {
    const { router, user } = renderAsk();
    await user.click(await screen.findByRole('button', { name: BOARD_QUESTION }));

    const log = screen.getByRole('log', { name: 'Conversation' });
    expect(within(log).getByText(BOARD_QUESTION)).toBeInTheDocument();

    expect(
      await within(log).findByText(
        'Yes. 412 seats had no sign-in for 90 days. They cost ₹14.2 L a year. The biggest:',
      ),
    ).toBeInTheDocument();
    const answer = answers()[0]!;
    const rows = within(answer)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(rows).toEqual([
      'Zoom Business · 224 seats₹3.8 L',
      'Miro Business · 85 seats₹2.2 L',
      'DocuSign Business · 38 seats₹1.7 L',
    ]);
    expect(
      within(answer).getByText('Based on: vendor usage reports for 86 apps, synced 2 hours ago'),
    ).toBeInTheDocument();
    expect(await within(answer).findByRole('link', { name: 'See savings ideas' })).toHaveAttribute(
      'href',
      '/m/acme/recommendations',
    );
    const helpful = within(answer).getByRole('group', { name: 'Was this helpful?' });
    expect(within(helpful).getByText('Helpful?')).toBeInTheDocument();
    expect(within(helpful).getByRole('button', { name: 'Yes' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    const followUps = screen.getByRole('list', { name: 'You could also ask' });
    expect(
      within(followUps)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([
      'What software are we paying for?',
      'Who is using Adobe Creative Cloud?',
      'What is renewing in the next 60 days?',
      'How much can we save?',
    ]);

    // The new conversation gets its own URL and joins the list
    expect(router.state.location.pathname).toMatch(/^\/m\/acme\/ask\/cv_\d+$/);
    const history = screen.getByRole('complementary', { name: 'Past conversations' });
    expect(
      await within(history).findByRole('link', { name: /licences nobody uses/ }),
    ).toBeInTheDocument();
  });

  it('asks a follow-up in the same conversation', async () => {
    const { router, user } = renderAsk();
    await user.click(await screen.findByRole('button', { name: BOARD_QUESTION }));
    await user.click(
      await screen.findByRole('button', { name: 'What is renewing in the next 60 days?' }),
    );

    expect(await screen.findByText(/12 apps renew in the next 60 days/)).toBeInTheDocument();
    expect(answers()).toHaveLength(2);
    const id = router.state.location.pathname;
    expect(id).toMatch(/\/ask\/cv_\d+$/);
  });

  it('Enter asks, Shift+Enter adds a line, and an empty box cannot be sent', async () => {
    const { user } = renderAsk();
    await screen.findByRole('heading', { name: /What would you like to know/ });

    expect(askButton()).toBeDisabled();
    await user.type(questionBox(), '   {Enter}');
    expect(answers()).toHaveLength(0);

    await user.clear(questionBox());
    await user.type(questionBox(), 'Who left{Shift>}{Enter}{/Shift}but still has seats?');
    expect(questionBox()).toHaveValue('Who left\nbut still has seats?');
    expect(answers()).toHaveLength(0);

    await user.keyboard('{Enter}');
    expect(
      await screen.findByText(/9 people who left still have 23 paid seats/),
    ).toBeInTheDocument();
    expect(questionBox()).toHaveValue('');
  });

  it('shows "Thinking…" and blocks a second question until the answer arrives', async () => {
    const release = heldAnswer();
    const { user } = renderAsk();
    await user.click(await screen.findByRole('button', { name: BOARD_QUESTION }));

    expect(await screen.findByRole('status')).toHaveTextContent('Thinking…');
    expect(screen.getByRole('log', { name: 'Conversation' })).toHaveAttribute('aria-busy', 'true');
    await user.type(questionBox(), 'Another one');
    expect(askButton()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Stop answering' })).toBeInTheDocument();

    release();
    expect(await screen.findByText('Here it is.')).toBeInTheDocument();
    await waitFor(() => expect(askButton()).toBeEnabled());
    expect(screen.queryByText('Thinking…')).not.toBeInTheDocument();
  });

  it('Stop keeps what has arrived and marks the answer stopped', async () => {
    heldAnswer();
    const { user } = renderAsk();
    await user.click(await screen.findByRole('button', { name: BOARD_QUESTION }));
    await user.click(await screen.findByRole('button', { name: 'Stop answering' }));

    expect(await screen.findByText('Stopped.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.type(questionBox(), 'x');
    expect(askButton()).toBeEnabled();
  });

  it('shows the error message, and Try again asks the same question again', async () => {
    let calls = 0;
    server.use(
      http.post(
        '/api/assistant/ask',
        () => {
          calls += 1;
          return new HttpResponse(
            sseFrame('error', {
              code: 'ASSISTANT_FAILED',
              message: "SpendWise couldn't answer that just now. Try again.",
            }),
            { headers: { 'Content-Type': 'text/event-stream' } },
          );
        },
        { once: true },
      ),
    );
    const { user } = renderAsk();
    await user.click(await screen.findByRole('button', { name: 'Who left but still has seats?' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("SpendWise couldn't answer that just now. Try again.");
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText(/9 people who left/)).toBeInTheDocument();
    expect(calls).toBe(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // The question is shown once, not twice
    expect(screen.getAllByText('Who left but still has seats?', { selector: 'p' })).toHaveLength(1);
  });

  it('a network failure shows the same error', async () => {
    server.use(http.post('/api/assistant/ask', () => HttpResponse.error()));
    const { user } = renderAsk();
    await user.type(
      await screen.findByRole('textbox', { name: 'Ask SpendWise a question' }),
      'Hi{Enter}',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent("I couldn't answer that.");
  });

  it('a stream that ends without "final" is an error', async () => {
    server.use(
      http.post(
        '/api/assistant/ask',
        () =>
          new HttpResponse(
            sseFrame('start', { conversationId: 'cv_x', messageId: 'm_x', title: 'x' }) +
              sseFrame('text', { delta: 'Half' }),
            {
              headers: { 'Content-Type': 'text/event-stream' },
            },
          ),
      ),
    );
    const { user } = renderAsk();
    await user.type(
      await screen.findByRole('textbox', { name: 'Ask SpendWise a question' }),
      'Hi{Enter}',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent("I couldn't answer that.");
  });

  it('after 30 questions in an hour, says so', async () => {
    server.use(
      http.post('/api/assistant/ask', () =>
        HttpResponse.json(
          {
            error: {
              code: 'RATE_LIMITED',
              message: "You've asked 30 questions this hour. Try again later.",
            },
          },
          { status: 429 },
        ),
      ),
    );
    const { user } = renderAsk();
    await user.type(
      await screen.findByRole('textbox', { name: 'Ask SpendWise a question' }),
      'Hi{Enter}',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "You've asked 30 questions this hour. Try again later.",
    );
  });

  it('only shows source links to this company’s screens', async () => {
    server.use(
      http.post(
        '/api/assistant/ask',
        () =>
          new HttpResponse(
            sseFrame('start', {
              conversationId: 'cv_links',
              messageId: 'm_links',
              title: 'Links',
            }) +
              sseFrame('text', { delta: 'Here.' }) +
              sseFrame('final', {
                sources: [
                  { label: 'See renewals', href: '/m/acme/renewals' },
                  { label: 'Other company', href: '/m/nova/renewals' },
                  { label: 'Elsewhere', href: 'https://evil.example/m/acme/renewals' },
                  { label: 'Unknown screen', href: '/m/acme/admin' },
                ],
                suggestions: [],
              }),
            { headers: { 'Content-Type': 'text/event-stream' } },
          ),
      ),
    );
    const { user } = renderAsk();
    await user.type(
      await screen.findByRole('textbox', { name: 'Ask SpendWise a question' }),
      'Links{Enter}',
    );
    const sources = await screen.findByRole('navigation', { name: 'Sources' });
    expect(
      within(sources)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual(['/m/acme/renewals']);
  });

  it.each([
    ['fallback', true],
    ['gemini', false],
  ])('an answer from %s says whether the AI model wrote it', async (provider, labelled) => {
    server.use(
      http.post(
        '/api/assistant/ask',
        () =>
          new HttpResponse(
            sseFrame('start', { conversationId: 'cv_p', messageId: 'm_p', title: 'P' }) +
              sseFrame('text', { delta: 'You pay for 94 apps.' }) +
              sseFrame('final', { sources: [], suggestions: [], provider }),
            { headers: { 'Content-Type': 'text/event-stream' } },
          ),
      ),
    );
    const { user } = renderAsk();
    await user.type(
      await screen.findByRole('textbox', { name: 'Ask SpendWise a question' }),
      'Apps?{Enter}',
    );
    expect(await screen.findByText('You pay for 94 apps.')).toBeInTheDocument();
    await screen.findByRole('button', { name: 'Yes' }); // the answer is done
    const label = screen.queryByText(/Quick answer from your data/);
    if (labelled) expect(label).toBeInTheDocument();
    else expect(label).not.toBeInTheDocument();
  });

  it('an answer with figures no tool returned asks the person to check them', async () => {
    server.use(
      http.post(
        '/api/assistant/ask',
        () =>
          new HttpResponse(
            sseFrame('start', { conversationId: 'cv_u', messageId: 'm_u', title: 'U' }) +
              sseFrame('text', { delta: 'You could save ₹9.9 L.' }) +
              sseFrame('final', {
                sources: [],
                suggestions: [],
                provider: 'gemini',
                unverified: true,
              }),
            { headers: { 'Content-Type': 'text/event-stream' } },
          ),
      ),
    );
    const { user } = renderAsk();
    await user.type(
      await screen.findByRole('textbox', { name: 'Ask SpendWise a question' }),
      'Savings?{Enter}',
    );
    expect(
      await screen.findByText('Check these figures on the linked screen.'),
    ).toBeInTheDocument();
  });

  it('the question box takes 500 characters and warns near the end', async () => {
    const { user } = renderAsk();
    await screen.findByRole('heading', { name: /What would you like to know/ });
    expect(questionBox()).toHaveAttribute('maxLength', '500');
    await user.click(questionBox());
    await user.paste('x'.repeat(449));
    expect(screen.queryByText(/characters left/)).not.toBeInTheDocument();
    await user.paste('x'.repeat(10));
    expect(screen.getByText('41 characters left')).toBeInTheDocument();
  });

  it('opens a past conversation', async () => {
    const { router, user } = renderAsk();
    const history = screen.getByRole('complementary', { name: 'Past conversations' });
    await user.click(
      await within(history).findByRole('link', { name: /Who left but still has seats/ }),
    );

    expect(router.state.location.pathname).toBe('/m/acme/ask/cv_leavers');
    const log = await screen.findByRole('log', { name: 'Conversation' });
    expect(within(log).getByText('Who left but still has seats?')).toBeInTheDocument();
    expect(within(log).getByText(/9 people who left/)).toBeInTheDocument();
    expect(
      within(history).getByRole('link', { name: /Who left but still has seats/ }),
    ).toHaveAttribute('aria-current', 'page');

    await user.click(screen.getByRole('button', { name: 'New conversation' }));
    expect(router.state.location.pathname).toBe('/m/acme/ask');
    expect(
      screen.getByRole('heading', { name: /What would you like to know/ }),
    ).toBeInTheDocument();
  });

  it('loads a conversation from its URL', async () => {
    renderAsk('/m/acme/ask/cv_savings');
    expect(
      await screen.findByText(/There are 24 open savings ideas worth ₹35.5 L a year/),
    ).toBeInTheDocument();
  });

  it('past conversations: skeleton, empty state, and an error with Try again', async () => {
    let fail = true;
    server.use(
      http.get('/api/assistant/conversations', () =>
        fail
          ? HttpResponse.json({ code: 'BOOM', message: 'down' }, { status: 500 })
          : HttpResponse.json({ items: [], nextCursor: null }),
      ),
    );
    const { user } = renderAsk();
    const history = screen.getByRole('complementary', { name: 'Past conversations' });
    expect(
      within(history).getByRole('status', { name: 'Loading conversations' }),
    ).toBeInTheDocument();

    const alert = await within(history).findByRole('alert', {}, { timeout: 3000 });
    expect(alert).toHaveTextContent("Couldn't load your conversations.");

    fail = false;
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await within(history).findByText('No conversations yet')).toBeInTheDocument();
  });

  it('Helpful? Yes is saved, confirmed with a toast, and can be undone', async () => {
    const { user } = renderAsk();
    await user.click(await screen.findByRole('button', { name: BOARD_QUESTION }));
    const yes = await screen.findByRole('button', { name: 'Yes' });

    await user.click(yes);
    expect(yes).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText('Thanks for your feedback')).toBeInTheDocument();
    await waitFor(() => expect([...feedbackValues()]).toContain(true));

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(yes).toHaveAttribute('aria-pressed', 'false'));
    await waitFor(() => expect([...feedbackValues()]).toContain(null));
  });

  it('every icon-only button and the question box have names', async () => {
    renderAsk();
    await screen.findByRole('heading', { name: /What would you like to know/ });
    expect(questionBox()).toBeInTheDocument();
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAccessibleName();
    }
  });
});

/** Feedback the mock has stored for the first streamed answer (msg ids start at 1 per test). */
function* feedbackValues() {
  for (let i = 1; i <= 5; i += 1) yield getMockFeedback(`msg_${i}`);
}
