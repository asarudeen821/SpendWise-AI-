import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { login } from '@/api/auth';
import { normalizeSession } from '@/api/normalize';
import { session } from '@/lib/session';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

/** Sign in through the mock API so requests carry a real mock token. */
async function signInAs(email: string) {
  const res = await login({ email, password: 'pw', remember: false });
  if (res.requires2fa) throw new Error('2FA account');
  session.signIn(normalizeSession(res));
}

async function openPicker(email = 'dev@consultant.app') {
  await signInAs(email);
  const user = userEvent.setup();
  const view = renderRoute('/companies');
  return { user, ...view };
}

const cards = () => within(screen.getByRole('list', { name: 'Your companies' }));

/** Replace the memberships reply for one test. */
function membershipsReply(
  transform: (list: Record<string, unknown>[]) => Record<string, unknown>[],
) {
  server.use(
    http.get('/api/me/memberships', () =>
      HttpResponse.json(
        transform([
          {
            merchantId: 'c_acme',
            slug: 'acme',
            name: 'Acme Corp',
            role: 'ADMIN',
            status: 'ACTIVE',
            pendingForYou: 3,
            lastOpenedAt: '2026-12-02T09:14:00Z',
            appCount: 86,
            savingsFoundInr: 3860000,
            logoUrl: null,
          },
        ]),
      ),
    ),
  );
}

describe('Company picker', () => {
  it('shows the board: greeting, count, both cards, search and footer', async () => {
    await openPicker();
    expect(await screen.findByRole('heading', { name: 'Welcome back, Dev' })).toBeInTheDocument();
    expect(
      await screen.findByText("You're a member of 2 companies. Which one do you want to open?"),
    ).toBeInTheDocument();

    const acme = cards().getByRole('button', { name: /^Open Acme Corp\./ });
    expect(acme).toHaveAccessibleName(
      'Open Acme Corp. Your role: Admin. 86 apps. ₹38.6 L savings found. 3 approvals waiting on you. Last opened 2 Dec 2026.',
    );
    expect(within(acme).getByText('Last opened')).toBeInTheDocument();
    expect(within(acme).getByText('spendwise.app/m/acme')).toBeInTheDocument();

    const nova = cards().getByRole('button', { name: /^Open Nova Retail\./ });
    expect(within(nova).getByText('₹4.2 L savings found')).toBeInTheDocument();
    expect(within(nova).getByText('No actions waiting')).toBeInTheDocument();
    expect(within(nova).queryByText('Last opened')).not.toBeInTheDocument();

    expect(screen.getByRole('searchbox', { name: 'Search companies' })).toHaveFocus();
    expect(screen.getByRole('link', { name: /Add a new company/ })).toHaveAttribute(
      'href',
      '/companies/new',
    );
    expect(screen.getByText(/Signed in as dev@consultant\.app/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use a different account' })).toBeInTheDocument();
  });

  it('opens a company by keyboard: sets X-Merchant-Id, records it, lands on the overview', async () => {
    const { user, router } = await openPicker();
    const patches: { company: string | null; body: unknown }[] = [];
    server.events.on('request:start', async ({ request }) => {
      if (request.method === 'PATCH' && request.url.endsWith('/api/me')) {
        patches.push({
          company: request.headers.get('X-Merchant-Id'),
          body: await request.clone().json(),
        });
      }
    });

    const nova = await screen.findByRole('button', { name: /^Open Nova Retail\./ });
    nova.focus();
    await user.keyboard('{Enter}');

    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)/ });
    expect(router.state.location.pathname).toBe('/m/nova/overview');
    expect(session.getCompanyId()).toBe('c_nova');
    expect(patches).toEqual([{ company: 'c_nova', body: { lastMerchantId: 'c_nova' } }]);
    server.events.removeAllListeners();
  });

  it('skips the picker for one active company, replacing the history entry', async () => {
    const { router } = await openPicker('solo@consultant.app');
    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)/ });
    expect(router.state.location.pathname).toBe('/m/acme/overview');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(screen.queryByRole('heading', { name: /Welcome back/ })).not.toBeInTheDocument();
  });

  it('a single paused company stays on the page, as text, not a button', async () => {
    membershipsReply((list) => list.map((m) => ({ ...m, status: 'SUSPENDED' })));
    await openPicker('solo@consultant.app');
    const group = await screen.findByRole('group', { name: /^Acme Corp\./ });
    expect(group).toHaveAccessibleName(/Paused by SpendWise\. Contact your admin\./);
    expect(screen.queryByRole('button', { name: /Acme Corp/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('search filters, shows a no-match state, and Esc clears it', async () => {
    const { user } = await openPicker();
    const search = await screen.findByRole('searchbox', { name: 'Search companies' });

    await user.type(search, 'nova');
    expect(cards().getAllByRole('button')).toHaveLength(1);

    await user.clear(search);
    await user.type(search, 'xyz');
    expect(screen.getByText('No companies match ‘xyz’')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(search).toHaveValue('');
    expect(cards().getAllByRole('button')).toHaveLength(2);

    await user.type(search, 'xyz');
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
  });

  it('shows the error banner and Try again loads the companies', async () => {
    let calls = 0;
    server.use(
      http.get('/api/me/memberships', () => {
        calls += 1;
        // The query client retries a server error once, so fail both tries
        return calls <= 2
          ? HttpResponse.json({ message: 'down' }, { status: 500 })
          : HttpResponse.json([]);
      }),
    );
    const { user } = await openPicker();

    const alert = await screen.findByRole('alert', {}, { timeout: 3000 });
    expect(alert).toHaveTextContent(
      "We couldn't load your companies. Check your connection and try again.",
    );
    expect(alert).toHaveFocus();

    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText("You're not part of a company yet")).toBeInTheDocument();
  });

  it('no companies: empty state with one next action', async () => {
    membershipsReply(() => []);
    await openPicker('new@consultant.app');
    expect(await screen.findByText("You're not part of a company yet")).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Add a new company/ })).toHaveLength(1);
  });

  it('shows card skeletons while loading', async () => {
    await openPicker();
    expect(screen.getByRole('status')).toHaveTextContent('Loading your companies');
    await screen.findByRole('list', { name: 'Your companies' });
  });

  it('"Use a different account" signs out to the signed-out page', async () => {
    const { user, router } = await openPicker();
    await user.click(await screen.findByRole('button', { name: 'Use a different account' }));
    // Every sign-out goes to /signed-out (master's useSignOut), which links back to sign in
    await screen.findByRole('heading', { name: "You've signed out" });
    expect(router.state.location.pathname).toBe('/signed-out');
    expect(router.state.location.search).toBe('?reason=manual');
    expect(session.get().status).toBe('signedOut');
  });
});
