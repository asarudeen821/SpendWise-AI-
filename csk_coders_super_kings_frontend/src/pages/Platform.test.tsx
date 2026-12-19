import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import { api, ApiError, authEvents } from '@/api/api';
import { login } from '@/api/auth';
import { normalizeSession } from '@/api/normalize';
import { UNDO_PAUSE_REASON } from '@/hooks/usePlatform';
import { session } from '@/lib/session';
import { staffView } from '@/lib/staffView';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

/** Sign in through the mock API so requests carry a real mock token. */
async function signInAs(email: string) {
  const res = await login({ email, password: 'pw', remember: false });
  if (res.requires2fa) throw new Error('2FA account');
  session.signIn(normalizeSession(res));
}

async function openConsole() {
  await signInAs('staff@spendwise.example');
  const user = userEvent.setup();
  render(<Toaster />);
  const view = renderRoute('/platform');
  await screen.findByRole('heading', { level: 1, name: 'Merchants' });
  return { user, ...view };
}

const table = () => screen.findByRole('table', { name: 'Companies' });
const rowNames = async () =>
  within(await table())
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0]!.querySelector('p')!.textContent);
const rowOf = async (name: string) =>
  within(await table())
    .getAllByRole('row')
    .find((r) => r.textContent?.includes(name))!;
const kpi = (label: string) =>
  within(screen.getByLabelText('Key numbers')).getByText(label).nextElementSibling?.textContent;
const chip = (name: RegExp) =>
  within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name });

function withPhone(run: () => Promise<void>) {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  return run().finally(() => {
    window.matchMedia = original;
  });
}

const REASON = 'Card payments failed three times';

beforeEach(() => {
  authEvents.onStaffViewEnded = () => {};
});
afterEach(() => staffView.end());

describe('Staff console: who can open it', () => {
  it('shows NotFound to anyone who is not SpendWise staff', async () => {
    await signInAs('dev@consultant.app');
    renderRoute('/platform');
    expect(await screen.findByText('Page not found')).toBeInTheDocument();
    expect(screen.queryByText('SpendWise staff console')).not.toBeInTheDocument();
  });

  it('the API hides the staff routes from everyone else (404)', async () => {
    await signInAs('dev@consultant.app');
    await expect(api('/platform/merchants')).rejects.toMatchObject({ status: 404 });
  });
});

describe('Staff console: the board', () => {
  it('shows the shell, title, KPIs, chips with counts and the first page of companies', async () => {
    await openConsole();
    expect(screen.getByText('SpendWise staff console')).toBeInTheDocument();
    expect(screen.getByText('Ravi Staff')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Exit' })).toHaveAttribute('href', '/companies');
    expect(screen.getByText('Every company on SpendWise')).toBeInTheDocument();

    await table();
    expect(kpi('Companies')).toBe('23');
    expect(kpi('Active this week')).toBe('17');
    expect(kpi('Total spend tracked')).toBe('₹25.3 Cr');
    expect(kpi('Open issues')).toBe('7');

    expect(
      within(screen.getByRole('group', { name: 'Status' }))
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['All 23', 'Active 16', 'Trial 6', 'Paused 1']);
    expect(chip(/^All/)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('searchbox', { name: 'Search companies' })).toHaveAttribute(
      'placeholder',
      'Search by company name or slug',
    );

    const acme = within(await rowOf('Acme Corp'));
    for (const text of ['acme', 'Growth', '42', '86', '₹3.86 Cr', '3 hours ago', 'Active']) {
      expect(acme.getByText(text)).toBeInTheDocument();
    }
    expect(acme.getByRole('button', { name: 'View Acme Corp read-only' })).toBeInTheDocument();
    expect(acme.getByRole('button', { name: 'Pause Acme Corp' })).toBeInTheDocument();
    expect(within(await rowOf('Nova Retail')).getByText('Trial')).toBeInTheDocument();

    const names = await rowNames();
    expect(names).toHaveLength(20);
    expect(names.slice(0, 3)).toEqual(['Acme Corp', 'Bluebird Logistics', 'Cedar Health']);
    expect(names).not.toContain('Zenith Labs');
  });

  it('loads the next page with the cursor', async () => {
    const { user } = await openConsole();
    await table();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(async () => expect(await rowNames()).toHaveLength(23));
    expect((await rowNames()).at(-1)).toBe('Zenith Labs');
    expect(within(await rowOf('Zenith Labs')).getByText('Paused')).toBeInTheDocument();
    expect(
      within(await rowOf('Zenith Labs')).getByRole('button', { name: 'Resume Zenith Labs' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('shows skeletons while loading', async () => {
    server.use(
      http.get(
        '/api/platform/merchants',
        async () => {
          await delay(200);
          return undefined;
        },
        { once: true },
      ),
    );
    await signInAs('staff@spendwise.example');
    renderRoute('/platform');
    expect(await screen.findByRole('status', { name: 'Loading companies' })).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Companies' })).toBeInTheDocument();
  });

  it('shows an inline error with Try again', async () => {
    let failing = true; // until Try again (the query client retries once by itself)
    server.use(
      http.get('/api/platform/merchants', () =>
        failing
          ? HttpResponse.json({ error: { code: 'SERVER_ERROR', message: 'Boom' } }, { status: 500 })
          : undefined,
      ),
    );
    await signInAs('staff@spendwise.example');
    const user = userEvent.setup();
    renderRoute('/platform');
    expect(
      await screen.findByText("We couldn't load companies.", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table', { name: 'Companies' })).toBeInTheDocument();
  });
});

describe('Staff console: search and chips', () => {
  it('searches by company name or slug after a short pause', async () => {
    const { user } = await openConsole();
    await table();
    await user.type(screen.getByRole('searchbox', { name: 'Search companies' }), 'zen');
    await waitFor(async () => expect(await rowNames()).toEqual(['Zenith Labs']));
    expect(chip(/^All/)).toHaveTextContent('All 1');

    await user.clear(screen.getByRole('searchbox', { name: 'Search companies' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search companies' }), 'bluebird');
    await waitFor(async () => expect(await rowNames()).toEqual(['Bluebird Logistics']));
  });

  it('filters by status', async () => {
    const { user } = await openConsole();
    await table();
    await user.click(chip(/^Paused/));
    expect(chip(/^Paused/)).toHaveAttribute('aria-pressed', 'true');
    await waitFor(async () => expect(await rowNames()).toEqual(['Zenith Labs']));

    await user.click(chip(/^Trial/));
    await waitFor(async () => expect(await rowNames()).toHaveLength(6));
    expect(await rowNames()).toContain('Nova Retail');
  });

  it('says when nothing matches, with one way out', async () => {
    const { user } = await openConsole();
    await table();
    await user.type(
      screen.getByRole('searchbox', { name: 'Search companies' }),
      'nothing-like-this',
    );
    expect(await screen.findByText('No companies match')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(await screen.findByRole('table', { name: 'Companies' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search companies' })).toHaveValue('');
  });
});

describe('Staff console: pause and resume', () => {
  it('pause needs a reason of 10+ characters, sends it, and offers Undo', async () => {
    const sent: unknown[] = [];
    server.use(
      http.post('/api/platform/merchants/:id/pause', async ({ request }) => {
        sent.push(await request.clone().json());
        return undefined;
      }),
    );
    const resumed: unknown[] = [];
    server.use(
      http.post('/api/platform/merchants/:id/resume', async ({ request }) => {
        resumed.push(await request.clone().json());
        return undefined;
      }),
    );
    const { user } = await openConsole();
    await user.click(
      within(await rowOf('Acme Corp')).getByRole('button', { name: 'Pause Acme Corp' }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Pause Acme Corp?' });
    await user.click(within(dialog).getByRole('button', { name: 'Pause company' }));
    expect(
      await within(dialog).findByText('Give a reason of at least 10 characters'),
    ).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Reason'), 'too short');
    await user.click(within(dialog).getByRole('button', { name: 'Pause company' }));
    expect(within(dialog).getByText('Give a reason of at least 10 characters')).toBeInTheDocument();
    expect(sent).toHaveLength(0);

    await user.clear(within(dialog).getByLabelText('Reason'));
    await user.type(within(dialog).getByLabelText('Reason'), REASON);
    expect(within(dialog).getByText(`${REASON.length}/500`)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Pause company' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(sent).toEqual([{ reason: REASON }]);
    await waitFor(async () =>
      expect(within(await rowOf('Acme Corp')).getByText('Paused')).toBeInTheDocument(),
    );

    expect(
      await screen.findByText("Acme Corp is paused. Its people can't sign in to it."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(resumed).toEqual([{ reason: UNDO_PAUSE_REASON }]));
    await waitFor(async () =>
      expect(within(await rowOf('Acme Corp')).getByText('Active')).toBeInTheDocument(),
    );
  });

  it('resumes a paused company', async () => {
    const { user } = await openConsole();
    await user.click(chip(/^Paused/));
    await waitFor(async () => expect(await rowNames()).toEqual(['Zenith Labs']));
    await user.click(screen.getByRole('button', { name: 'Resume Zenith Labs' }));
    const dialog = await screen.findByRole('dialog', { name: 'Resume Zenith Labs?' });
    await user.type(within(dialog).getByLabelText('Reason'), 'Payment received, all clear');
    await user.click(within(dialog).getByRole('button', { name: 'Resume company' }));
    expect(await screen.findByText('Zenith Labs is active again')).toBeInTheDocument();
    expect(await screen.findByText('No companies match')).toBeInTheDocument(); // no longer paused
  });

  it('shows the server message when the company is already paused (409)', async () => {
    server.use(
      http.post('/api/platform/merchants/:id/pause', () =>
        HttpResponse.json(
          { error: { code: 'ALREADY_PAUSED', message: 'This company is already paused' } },
          { status: 409 },
        ),
      ),
    );
    const { user } = await openConsole();
    await user.click(
      within(await rowOf('Acme Corp')).getByRole('button', { name: 'Pause Acme Corp' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Reason'), REASON);
    await user.click(within(dialog).getByRole('button', { name: 'Pause company' }));
    expect(await within(dialog).findByText('This company is already paused')).toBeInTheDocument();
  });
});

describe('Staff console: view read-only', () => {
  it('opens the company with the read-only token, a yellow banner and no actions; Exit returns', async () => {
    const auth: string[] = [];
    server.use(
      http.get('/api/dashboard/summary', ({ request }) => {
        auth.push(request.headers.get('Authorization') ?? '');
        return undefined;
      }),
    );
    const { user, router } = await openConsole();
    await user.click(
      within(await rowOf('Acme Corp')).getByRole('button', { name: 'View Acme Corp read-only' }),
    );

    expect(await screen.findByText('Viewing Acme Corp as staff · read only')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/m/acme/overview');
    await waitFor(() => expect(auth.length).toBeGreaterThan(0));
    expect(auth.every((h) => h.startsWith('Bearer mock-staff.c_acme.'))).toBe(true);

    // Actions on the page are hidden: Ask (it writes) and anything behind a role check
    await screen.findByRole('heading', { level: 1 });
    const page = within(screen.getByRole('main'));
    expect(page.queryByRole('link', { name: /Ask SpendWise/ })).not.toBeInTheDocument();
    expect(page.queryByRole('button', { name: /^(Approve|Review)/ })).not.toBeInTheDocument();

    // And the API refuses any change made with the read-only token
    const write = api('/vendors', { method: 'POST', body: { name: 'Nope' } });
    await expect(write).rejects.toBeInstanceOf(ApiError);
    await expect(write).rejects.toMatchObject({ status: 403, code: 'READ_ONLY' });

    await user.click(screen.getByRole('button', { name: 'Exit' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Merchants' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/platform');
    expect(staffView.get()).toBeNull();
    expect(screen.queryByText(/as staff · read only/)).not.toBeInTheDocument();
  });

  it('ends the view when the read-only token is no longer accepted (401)', async () => {
    let ended = false;
    authEvents.onStaffViewEnded = () => {
      ended = true;
    };
    staffView.start({
      token: 'mock-staff.c_acme.9',
      companyId: 'c_acme',
      slug: 'acme',
      name: 'Acme Corp',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    server.use(
      http.get('/api/vendors', () =>
        HttpResponse.json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, { status: 401 }),
      ),
    );
    await expect(api('/vendors')).rejects.toMatchObject({ status: 401, code: 'READ_ONLY_ENDED' });
    expect(ended).toBe(true);
    expect(staffView.get()).toBeNull();
  });
});

describe('Staff console: phone layout', () => {
  it('shows cards instead of the table under 768px', async () => {
    await withPhone(async () => {
      await openConsole();
      const cards = await screen.findByRole('list', { name: 'Companies' });
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      const acme = within(cards).getByRole('listitem', { name: 'Acme Corp' });
      expect(within(acme).getByText('₹3.86 Cr')).toBeInTheDocument();
      expect(within(acme).getByText('42 · 86')).toBeInTheDocument();
      expect(
        within(acme).getByRole('button', { name: 'View Acme Corp read-only' }),
      ).toBeInTheDocument();
      expect(within(acme).getByRole('button', { name: 'Pause Acme Corp' })).toBeInTheDocument();
    });
  });
});
