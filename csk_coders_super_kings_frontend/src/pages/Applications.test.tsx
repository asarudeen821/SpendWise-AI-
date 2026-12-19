import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import type { Role } from '@/api/auth';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

const dev = mockAccounts['dev@consultant.app']!;
const multi = mockAccounts['multi@consultant.app']!;

function signInAs(role: Role) {
  session.signIn({
    accessToken: 't',
    user: dev.user,
    memberships: [{ ...dev.memberships[0]!, role }],
  });
}

const open = async (path = '/m/acme/applications') => {
  const view = renderRoute(path);
  await screen.findByRole('heading', { level: 1, name: 'Applications' });
  return view;
};
const rowOf = async (name: string) =>
  (await screen.findByRole('cell', { name: new RegExp(`^${name}`) })).closest('tr')! as HTMLElement;

describe('Applications', () => {
  it('shows the board: totals, banner, chips, columns and the biggest apps', async () => {
    signInAs('ADMIN');
    await open();
    const totals = await screen.findByRole('region', { name: 'Application totals' });
    expect(totals).toHaveTextContent('Apps in use94');
    expect(totals).toHaveTextContent('86 paid · 8 free or personal');
    expect(totals).toHaveTextContent('Approved86');
    expect(totals).toHaveTextContent('Not approved8');
    expect(totals).toHaveTextContent('₹3.4 L a year');
    expect(totals).toHaveTextContent('Overlapping apps5');

    expect(
      screen.getByRole('heading', { name: '8 apps are used without approval (shadow IT)' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/3 found this month/)).toBeInTheDocument();

    for (const chip of ['All · 94', 'Approved · 86', 'Not approved · 7', 'Under review · 1']) {
      expect(screen.getByRole('button', { name: chip })).toBeInTheDocument();
    }
    const table = screen.getByRole('table');
    for (const col of [
      'App',
      'Status',
      'How we found it',
      'Users',
      'Subscriptions',
      'Yearly cost',
      'What to do',
    ]) {
      expect(within(table).getByRole('columnheader', { name: col })).toBeInTheDocument();
    }
    const rows = within(table).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Microsoft 365 E3');
    expect(rows[1]).toHaveTextContent('1,604');
    expect(rows[1]).toHaveTextContent('₹69.3 L');
    expect(rows[2]).toHaveTextContent('Salesforce Sales Cloud');
    expect(rows[3]).toHaveTextContent('Adobe Creative Cloud');
    expect(rows[3]).toHaveTextContent('2 plans bought by Design and Marketing.');
    expect(screen.getByText(/Showing 25 of 94 apps/)).toBeInTheDocument();
  });

  it('"Review them" shows the apps nobody approved, with what to do about each', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    const { router } = await open();
    await user.click(await screen.findByRole('button', { name: 'Review them' }));
    expect(await screen.findByText(/Showing 7 of 7 apps/)).toBeInTheDocument();
    expect(router.state.location.search).toBe('?status=NOT_APPROVED');
    expect(screen.getByRole('button', { name: 'Not approved · 7' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const notion = await rowOf('Notion');
    expect(notion).toHaveTextContent('Not approved');
    expect(notion).toHaveTextContent('Google sign-in (37 people)');
    expect(notion).toHaveTextContent('Overlaps with Confluence, which you pay for.');
    expect(
      within(notion).getByRole('button', { name: 'Move to Confluence: Notion' }),
    ).toBeInTheDocument();
    const loom = await rowOf('Loom');
    expect(loom).toHaveTextContent('Free plan');
    expect(within(loom).getByRole('button', { name: 'Ask an owner: Loom' })).toBeInTheDocument();
  });

  it('chips and search filter the list and keep it in the URL', async () => {
    const user = userEvent.setup();
    signInAs('VIEWER');
    const { router } = await open();
    await user.click(await screen.findByRole('button', { name: 'Under review · 1' }));
    const calendly = await rowOf('Calendly');
    expect(calendly).toHaveTextContent('Owner asked for approval on 28 Nov.');
    expect(router.state.location.search).toBe('?status=UNDER_REVIEW');

    await user.click(screen.getByRole('button', { name: /^All · 94/ }));
    await user.type(screen.getByLabelText('Search apps or categories'), 'canva');
    expect(await screen.findByText(/Showing 1 of 1 app\b/)).toBeInTheDocument();
    expect(router.state.location.search).toBe('?q=canva');

    await user.clear(screen.getByLabelText('Search apps or categories'));
    await user.type(screen.getByLabelText('Search apps or categories'), 'nothing like this');
    expect(await screen.findByText('No apps match')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all apps' }));
    expect(await screen.findByText(/Showing 25 of 94 apps/)).toBeInTheDocument();
  });

  it('approving moves the app to Subscriptions; Undo puts it back', async () => {
    const user = userEvent.setup();
    signInAs('PROCUREMENT');
    render(<Toaster />);
    await open('/m/acme/applications?status=NOT_APPROVED');
    await user.click(
      within(await rowOf('Grammarly Business')).getByRole('button', {
        name: 'Approve Grammarly Business',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Approve Grammarly Business' });
    await waitFor(() =>
      expect(within(dialog).getByRole('option', { name: /Priya N\./ })).toBeInTheDocument(),
    );
    await user.selectOptions(within(dialog).getByLabelText('Owner'), 'u_priya');
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(
      await screen.findByText(
        "Grammarly Business approved. It's now in Subscriptions, owned by Priya N.",
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Showing 6 of 6 apps/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Application totals' })).toHaveTextContent(
      'Approved87',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText(/Showing 7 of 7 apps/)).toBeInTheDocument();
    expect(await rowOf('Grammarly Business')).toHaveTextContent('Not approved');
  });

  it('an owner must be chosen before approving', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    await open('/m/acme/applications?status=NOT_APPROVED');
    await user.click(
      within(await rowOf('Otter.ai')).getByRole('button', { name: 'Approve Otter.ai' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Approve Otter.ai' });
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await within(dialog).findByText('Choose who owns this app')).toBeInTheDocument();
  });

  it('"Move to" replaces the app and adds a savings idea', async () => {
    const user = userEvent.setup();
    signInAs('OWNER');
    render(<Toaster />);
    await open('/m/acme/applications?status=NOT_APPROVED');
    await user.click(
      within(await rowOf('Canva Pro')).getByRole('button', { name: 'Move to Adobe: Canva Pro' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Block or replace Canva Pro' });
    expect(within(dialog).getByLabelText('Replace it with an approved app')).toBeChecked();
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Move people to')).toHaveDisplayValue(
        'Adobe Creative Cloud',
      ),
    );
    await user.click(within(dialog).getByRole('button', { name: /Move people|Replace|Block/ }));

    expect(
      await screen.findByText(
        /Moving Canva Pro to Adobe Creative Cloud\. 14 people were told and a savings idea was added\./,
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Showing 6 of 6 apps/)).toBeInTheDocument();
  });

  it('"Block or replace" in the menu can block outright: no savings idea, Undo brings it back', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    render(<Toaster />);
    await open('/m/acme/applications?status=NOT_APPROVED');
    await user.click(
      within(await rowOf('ChatGPT Plus')).getByRole('button', {
        name: 'More actions for ChatGPT Plus',
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Block or replace' }));
    const dialog = await screen.findByRole('dialog', { name: 'Block or replace ChatGPT Plus' });
    // No approved alternative, so it starts on Block
    expect(within(dialog).getByLabelText('Block it')).toBeChecked();
    expect(
      within(dialog).getByText(/We'll tell the 11 people who use ChatGPT Plus/),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Block ChatGPT Plus' }));

    const toastText = await screen.findByText('ChatGPT Plus blocked. 11 people were told.');
    expect(await screen.findByText(/Showing 6 of 6 apps/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Application totals' })).toHaveTextContent(
      'Apps in use93',
    );

    fireEvent.click(within(toastText.closest('li')!).getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText(/Showing 7 of 7 apps/)).toBeInTheDocument();
  });

  it('replacing needs an approved app to move people to', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    await open('/m/acme/applications?status=NOT_APPROVED');
    await user.click(
      within(await rowOf('Otter.ai')).getByRole('button', { name: 'More actions for Otter.ai' }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Block or replace' }));
    const dialog = await screen.findByRole('dialog', { name: 'Block or replace Otter.ai' });
    await user.click(within(dialog).getByLabelText('Replace it with an approved app'));
    await user.click(within(dialog).getByRole('button', { name: /^Move people/ }));
    expect(await within(dialog).findByRole('combobox', { name: 'Move people to' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('"Decide" on an app under review offers Approve or Block', async () => {
    const user = userEvent.setup();
    signInAs('PROCUREMENT');
    await open('/m/acme/applications?status=UNDER_REVIEW');
    await user.click(
      within(await rowOf('Calendly')).getByRole('button', { name: 'Decide: Calendly' }),
    );
    const decide = await screen.findByRole('dialog', { name: 'Decide on Calendly' });
    await user.click(within(decide).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByRole('dialog', { name: 'Approve Calendly' })).toBeInTheDocument();
  });

  it('"Add an app" adds an approved app with its owner', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    render(<Toaster />);
    await open();
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: 'Add an app' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an app' });
    await user.click(within(dialog).getByRole('button', { name: 'Add app' }));
    expect(within(dialog).getByLabelText('App name')).toHaveAttribute('aria-invalid', 'true');

    await user.type(within(dialog).getByLabelText('App name'), 'Linear');
    await waitFor(() =>
      expect(within(dialog).getByRole('option', { name: /Arun K\./ })).toBeInTheDocument(),
    );
    await user.selectOptions(within(dialog).getByLabelText('Owner'), 'u_arun');
    await user.type(within(dialog).getByLabelText('Yearly cost (₹, optional)'), '96000');
    await user.click(within(dialog).getByRole('button', { name: 'Add app' }));

    expect(await screen.findByText('Linear was added')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Approved · 87' })).toBeInTheDocument();
  });

  it('asking an owner puts the app under review', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    render(<Toaster />);
    await open('/m/acme/applications?status=NOT_APPROVED');
    await user.click(
      within(await rowOf('Loom')).getByRole('button', { name: 'Ask an owner: Loom' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Ask an owner about Loom' });
    await waitFor(() =>
      expect(within(dialog).getByRole('option', { name: /Meera S\./ })).toBeInTheDocument(),
    );
    await user.selectOptions(within(dialog).getByLabelText('Who should decide?'), 'u_meera');
    await user.click(within(dialog).getByRole('button', { name: /Ask/ }));
    expect(await screen.findByText('Asked Meera S. to review Loom.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Under review · 2' })).toBeInTheDocument();
  });

  it.each<Role>(['FINANCE', 'VIEWER', 'APP_OWNER'])(
    '%s can look but sees no actions',
    async (role) => {
      signInAs(role);
      await open('/m/acme/applications?status=NOT_APPROVED');
      await rowOf('Notion');
      expect(screen.queryByRole('button', { name: /^Approve / })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /More actions/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Add an app' })).not.toBeInTheDocument();
    },
  );

  it('a company with no apps yet offers to connect Google Workspace', async () => {
    session.signIn({ accessToken: 't', user: multi.user, memberships: multi.memberships });
    await open('/m/zenith/applications');
    expect(await screen.findByText('No apps found yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Connect Google Workspace' })).toHaveAttribute(
      'href',
      '/m/zenith/integrations',
    );
    expect(
      screen.queryByRole('heading', { name: /used without approval/ }),
    ).not.toBeInTheDocument();
  });

  it('an error offers Try again, which recovers', async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(
      http.get('/api/applications', () =>
        fail
          ? HttpResponse.json({ error: { code: 'SERVER_ERROR', message: 'Down' } }, { status: 500 })
          : undefined,
      ),
    );
    signInAs('ADMIN');
    await open();
    expect(
      await screen.findByText("We couldn't load your apps.", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('region', { name: 'Application totals' })).toBeInTheDocument();
  });

  it('shows cards instead of a table on small screens', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      signInAs('ADMIN');
      await open('/m/acme/applications?status=NOT_APPROVED');
      const list = await screen.findByRole('list', { name: 'Apps people use at the company' });
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(list).toHaveTextContent('Notion');
      expect(within(list).getByRole('button', { name: 'Approve Notion' })).toBeInTheDocument();
    } finally {
      window.matchMedia = original;
    }
  });
});
