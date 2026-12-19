import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import { afterAll, beforeAll, vi } from 'vitest';
import type { Role } from '@/api/auth';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

/*
 * jsdom's FormData and File can't be sent through Node's fetch, so uploads would never reach the
 * mock server. Use Node's own classes in this file, as a browser would (same as Contracts.test).
 */
const NodeFormData = (
  await new Response('a=1', {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  }).formData()
).constructor as typeof FormData;
beforeAll(() => {
  vi.stubGlobal('FormData', NodeFormData);
  vi.stubGlobal('File', NodeFile);
  vi.stubGlobal('Blob', NodeBlob);
});
afterAll(() => vi.unstubAllGlobals());

function signInAs(email: keyof typeof mockAccounts) {
  const account = mockAccounts[email]!;
  session.signIn({
    accessToken: `mock-access.${btoa(email)}.1`,
    user: account.user,
    memberships: account.memberships,
  });
}

const open = async () => {
  renderRoute('/m/acme/integrations');
  await screen.findByRole('heading', { name: 'Integrations' });
  await screen.findByRole('heading', { name: 'Finance systems' });
};

describe('Integrations', () => {
  it('shows the KPIs, the data checks and every group', async () => {
    signInAs('dev@consultant.app');
    await open();
    expect(screen.getByText('18 of 22')).toBeInTheDocument();
    expect(screen.getByText('Right company')).toBeInTheDocument();
    expect(screen.getAllByText('Needs a look')).toHaveLength(2);
    for (const g of ['Procurement systems', 'Employee systems', 'Software vendor APIs']) {
      expect(screen.getByRole('heading', { name: g })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Fix connection: SAP S/4HANA' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Upload CSV instead: Salesforce' }),
    ).toBeInTheDocument();
  });

  it('filters with the chips', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'Needs attention' }));
    expect(screen.queryByRole('heading', { name: 'Employee systems' })).not.toBeInTheDocument();
    expect(screen.getByText('SAP S/4HANA')).toBeInTheDocument();
    expect(screen.getByText('Zoom')).toBeInTheDocument();
  });

  it('connecting a system turns its pill to Connected', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'Connect: Salesforce' }));
    const card = screen.getByRole('heading', { name: 'Salesforce' }).closest('div')!.parentElement!
      .parentElement!;
    expect(await within(card).findByText('Connected')).toBeInTheDocument();
  });

  it('hides every action from a role that cannot change integrations', async () => {
    signInAs('finance@consultant.app');
    await open();
    expect(screen.queryByRole('button', { name: /^Connect:/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Import CSV or Excel' })).not.toBeInTheDocument();
  });
});

/** The card of one system, found by its name. */
// hidden: the card can be read while a dialog covers the page (it is still there behind it)
const cardOf = (name: string) =>
  screen.getByRole('heading', { name, hidden: true }).closest<HTMLElement>('[aria-label]')!;

const serverError = () =>
  HttpResponse.json({ code: 'SERVER_ERROR', message: 'Down' }, { status: 500 });

describe('Integrations: disconnect', () => {
  it('only live connections have the menu, and only for a role that may change integrations', async () => {
    signInAs('dev@consultant.app');
    await open();
    for (const name of ['Slack', 'Tally Prime', 'Zoom']) {
      expect(screen.getByRole('button', { name: `More actions for ${name}` })).toBeInTheDocument();
    }
    // Not connected, or fed by files: nothing to disconnect
    for (const name of ['Salesforce', 'Zoho Books']) {
      expect(
        screen.queryByRole('button', { name: `More actions for ${name}` }),
      ).not.toBeInTheDocument();
    }
  });

  it('a role that cannot change integrations sees no menu', async () => {
    signInAs('finance@consultant.app');
    await open();
    expect(screen.queryByRole('button', { name: /^More actions for/ })).not.toBeInTheDocument();
  });

  it('confirms, disconnects, shows a toast and turns the card to Not connected', async () => {
    const user = userEvent.setup();
    render(<Toaster />);
    signInAs('dev@consultant.app');
    await open();
    expect(within(cardOf('Slack')).getByText('Connected')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'More actions for Slack' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Disconnect' }));
    const dialog = await screen.findByRole('dialog', { name: 'Disconnect Slack?' });
    expect(
      within(dialog).getByText('SpendWise stops reading Slack. Data already imported stays.'),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByText('Slack is disconnected')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Disconnect Slack?' })).not.toBeInTheDocument(),
    );
    expect(await within(cardOf('Slack')).findByText('Not connected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect: Slack' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'More actions for Slack' }),
    ).not.toBeInTheDocument();
  });

  it('Cancel leaves the system connected', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'More actions for Tally Prime' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Disconnect' }));
    const dialog = await screen.findByRole('dialog', { name: 'Disconnect Tally Prime?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(within(cardOf('Tally Prime')).getByText('Connected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sync now: Tally Prime' })).toBeInTheDocument();
  });

  it('a broken connection can be disconnected too', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'More actions for Zoom' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Disconnect' }));
    const dialog = await screen.findByRole('dialog', { name: 'Disconnect Zoom?' });
    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    expect(await within(cardOf('Zoom')).findByText('Not connected')).toBeInTheDocument();
    expect(
      within(cardOf('Zoom')).queryByText(
        'Zoom says we no longer have permission to read licences.',
      ),
    ).not.toBeInTheDocument();
  });

  it('when the server fails, says so and keeps the dialog open to try again', async () => {
    const user = userEvent.setup();
    render(<Toaster />);
    let fail = true;
    server.use(
      http.post('/api/integrations/:key/disconnect', () => (fail ? serverError() : undefined)),
    );
    signInAs('dev@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'More actions for Slack' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Disconnect' }));
    const dialog = await screen.findByRole('dialog', { name: 'Disconnect Slack?' });
    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    expect(
      await screen.findByText('We could not disconnect Slack. Try again.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Disconnect Slack?' })).toBeInTheDocument();
    expect(within(cardOf('Slack')).getByText('Connected')).toBeInTheDocument();

    fail = false;
    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByText('Slack is disconnected')).toBeInTheDocument();
    expect(await within(cardOf('Slack')).findByText('Not connected')).toBeInTheDocument();
  });
});

describe('Integrations: import a file', () => {
  it('checks the file first, then imports the good rows', async () => {
    const user = userEvent.setup();
    render(<Toaster />);
    signInAs('dev@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'Upload latest file: Zoho Books' }));
    const dialog = await screen.findByRole('dialog', { name: 'Upload a file for Zoho Books' });
    expect(
      within(dialog).getByText('We check the file first. Nothing is saved until you press Import.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Import good rows' })).toBeDisabled();

    const csv = new File(
      ['vendor,amount,paid_on,invoice\nZoom,12000,2026-11-01,INV-1\nSlack,8000,2026-11-02,INV-2\n'],
      'zoho-november.csv',
      { type: 'text/csv' },
    );
    await user.upload(within(dialog).getByLabelText('Choose a invoices file'), csv);

    // The preview: nothing saved yet
    expect(await within(dialog).findByText('zoho-november.csv')).toBeInTheDocument();
    expect(within(dialog).getByText('rows read')).toHaveTextContent(/^2 rows read$/);
    expect(within(dialog).getByText('columns matched')).toHaveTextContent(
      /^4 of 4 columns matched$/,
    );
    expect(within(dialog).getByText('emails need a match')).toHaveTextContent(
      /^0 emails need a match$/,
    );
    expect(screen.queryByText('Imported 2 good rows.')).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Import 2 good rows' }));
    expect(await screen.findByText('Imported 2 good rows')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // The data checks show the green banner
    expect(await screen.findByText('Imported 2 good rows.')).toBeInTheDocument();
  });

  it('a file that is not CSV or Excel is refused before it is sent', async () => {
    // Let the wrong file through the picker, as a person could by choosing "All files"
    const user = userEvent.setup({ applyAccept: false });
    signInAs('dev@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'Upload latest file: Zoho Books' }));
    const dialog = await screen.findByRole('dialog', { name: 'Upload a file for Zoho Books' });
    await user.upload(
      within(dialog).getByLabelText('Choose a invoices file'),
      new File(['x'], 'notes.pdf', { type: 'application/pdf' }),
    );
    expect(
      await within(dialog).findByText('Choose a CSV or Excel file (.csv or .xlsx).'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Import good rows' })).toBeDisabled();
  });
});

describe('Integrations: back from the sign-in page', () => {
  it('?connected= shows a toast with the system name, then tidies the address', async () => {
    render(<Toaster />);
    signInAs('dev@consultant.app');
    const { router } = renderRoute('/m/acme/integrations?connected=google_workspace');
    expect(await screen.findByText('Google Workspace is connected')).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(router.state.location.pathname).toBe('/m/acme/integrations');
  });

  it('?error= says what went wrong in plain words', async () => {
    render(<Toaster />);
    signInAs('dev@consultant.app');
    const { router } = renderRoute('/m/acme/integrations?error=invalid_state');
    expect(await screen.findByText('The link expired. Try connecting again.')).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('keeps the chip filter while tidying the address', async () => {
    render(<Toaster />);
    signInAs('dev@consultant.app');
    const { router } = renderRoute('/m/acme/integrations?show=vendor-apis&error=access_denied');
    expect(await screen.findByText('Connecting was cancelled.')).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toBe('?show=vendor-apis'));
  });
});

describe('Integrations: data checks', () => {
  it('shows the four tiles with their state and the fix link', async () => {
    signInAs('dev@consultant.app');
    await open();
    const card = screen
      .getByRole('heading', { name: 'Data checks' })
      .closest<HTMLElement>('[aria-labelledby]')!;
    const tiles = within(card).getAllByRole('listitem');
    expect(tiles).toHaveLength(4);
    const tile = (title: string) => tiles.find((t) => within(t).queryByText(title))!;

    expect(within(tile('Right company')).getByText('Passed')).toBeInTheDocument();
    expect(within(tile('Duplicates')).getByText('Passed')).toBeInTheDocument();
    expect(within(tile('People matched')).getByText('Needs a look')).toBeInTheDocument();
    expect(
      within(tile('People matched')).getByText('7 emails in the last file match nobody yet.'),
    ).toBeInTheDocument();
    expect(within(tile('Missing prices')).getByText('Needs a look')).toBeInTheDocument();
    expect(
      within(tile('Missing prices')).getByRole('link', { name: 'Add prices' }),
    ).toHaveAttribute('href', '/m/acme/subscriptions');
  });

  it('an error offers Try again, which recovers', async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(http.get('/api/data-checks', () => (fail ? serverError() : undefined)));
    signInAs('dev@consultant.app');
    await open();
    expect(
      await screen.findByText('We could not load the data checks.', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Right company')).toBeInTheDocument();
  });
});

describe('Integrations: phone layout', () => {
  it('works at 360px: cards stack and every action, menu and dialog is reachable', async () => {
    const user = userEvent.setup();
    const originalMatch = window.matchMedia;
    const originalWidth = window.innerWidth;
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    })) as unknown as typeof window.matchMedia;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 });
    try {
      signInAs('dev@consultant.app');
      await open();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      // One column on a phone: the grids only widen from the sm breakpoint
      const finance = screen.getByRole('heading', { name: 'Finance systems' }).parentElement!;
      const grid = within(finance).getByRole('list');
      expect(grid.className).toMatch(/(^|\s)grid(\s|$)/);
      expect(grid.className).not.toMatch(/(^|\s)grid-cols-/);
      expect(within(grid).getAllByRole('listitem')).toHaveLength(4);

      expect(screen.getByRole('button', { name: 'Sync now: Tally Prime' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'More actions for Tally Prime' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Disconnect' }));
      const dialog = await screen.findByRole('dialog', { name: 'Disconnect Tally Prime?' });
      // The buttons stack on a phone, the main one on top
      const footer = within(dialog).getByRole('button', { name: 'Cancel' }).parentElement!;
      expect(footer.className).toContain('flex-col-reverse');
    } finally {
      window.matchMedia = originalMatch;
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
    }
  });
});

/** Dev's account in Acme with another role (the mock lets Dev change things; the page hides by role). */
function signInWithRole(role: Role) {
  const dev = mockAccounts['dev@consultant.app']!;
  session.signIn({
    accessToken: `mock-access.${btoa('dev@consultant.app')}.1`,
    user: dev.user,
    memberships: [{ ...dev.memberships[0]!, role }],
  });
}

describe('Integrations: each state', () => {
  it('shows skeletons while the list loads', async () => {
    server.use(
      http.get('/api/integrations', async () => {
        await delay('infinite');
      }),
    );
    signInAs('dev@consultant.app');
    renderRoute('/m/acme/integrations');
    await screen.findByRole('heading', { name: 'Integrations' });
    const summary = screen.getByRole('region', { name: 'Summary' });
    expect(summary.querySelectorAll('.sw-shimmer')).toHaveLength(4);
    expect(screen.queryByRole('heading', { name: 'Finance systems' })).not.toBeInTheDocument();
  });

  it('a list error offers Try again, which recovers', async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(http.get('/api/integrations', () => (fail ? serverError() : undefined)));
    signInAs('dev@consultant.app');
    renderRoute('/m/acme/integrations');
    expect(
      await screen.findByText('We could not load your integrations.', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Finance systems' })).toBeInTheDocument();
  });

  it('an empty filter says so and offers one next step: Show all', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/integrations', () =>
        HttpResponse.json({
          items: [
            {
              key: 'slack',
              name: 'Slack',
              group: 'vendor-apis',
              status: 'connected',
              description: 'Seats and last active day',
              lastSyncAt: '2026-12-05T05:00:00.000Z',
              lastFileAt: null,
              autoEveryHours: 6,
              issue: null,
              uploadKind: 'usage',
              canUploadInstead: true,
            },
          ],
          summary: {
            connected: 1,
            vendorApps: { withUsage: 1, total: 1 },
            needsAttention: 0,
            lastFullSyncAt: '2026-12-05T05:00:00.000Z',
            nextSyncInHours: 4,
          },
        }),
      ),
    );
    signInAs('dev@consultant.app');
    const { router } = renderRoute('/m/acme/integrations?show=attention');
    expect(await screen.findByText('Everything is working')).toBeInTheDocument();
    expect(screen.getByText('No connection needs a fix right now.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all' }));
    expect(await screen.findByRole('heading', { name: 'Slack' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
  });

  it('when the server says the system is already off, shows its words', async () => {
    const user = userEvent.setup();
    render(<Toaster />);
    server.use(
      http.post('/api/integrations/:key/disconnect', () =>
        HttpResponse.json(
          { code: 'NOT_CONNECTED', message: 'This system is not connected' },
          { status: 422 },
        ),
      ),
    );
    signInAs('dev@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'More actions for Okta' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Disconnect' }));
    const dialog = await screen.findByRole('dialog', { name: 'Disconnect Okta?' });
    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByText('This system is not connected')).toBeInTheDocument();
  });
});

describe('Integrations: each role', () => {
  it('an owner can disconnect', async () => {
    signInWithRole('OWNER');
    await open();
    expect(screen.getByRole('button', { name: 'More actions for Slack' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sync now: Slack' })).toBeInTheDocument();
  });

  it.each<Role>(['APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER', 'PLATFORM_ADMIN'])(
    '%s sees the systems but no actions',
    async (role) => {
      signInWithRole(role);
      await open();
      expect(screen.getByRole('heading', { name: 'Slack' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^More actions for/ })).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /^(Connect|Sync now|Fix connection):/ }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Import CSV or Excel' })).not.toBeInTheDocument();
    },
  );
});
