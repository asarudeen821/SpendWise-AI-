import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Toaster, toast } from 'sonner';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { MOCK_OWNERS } from '@/mocks/subscriptionsData';
import { renderRoute } from '@/test/renderRoute';

const multi = mockAccounts['multi@consultant.app']!;
const dev = mockAccounts['dev@consultant.app']!;

function signInAs(account: typeof dev, role?: (typeof dev.memberships)[number]['role']) {
  const memberships = role ? account.memberships.map((m) => ({ ...m, role })) : account.memberships;
  session.signIn({ accessToken: 't', user: account.user, memberships });
}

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

// Toasts live in one shared store, so one left open would show up in the next test
afterEach(() => {
  toast.dismiss();
});

const open = async (path = '/m/acme/subscriptions') => {
  render(<Toaster />);
  const view = renderRoute(path);
  await screen.findByRole('heading', { name: 'Subscriptions' });
  return view;
};

describe('Subscriptions', () => {
  it('shows the board: header sentence, chip counts, columns and first rows', async () => {
    signInAs(dev);
    await open();
    expect(await screen.findByText('Every app Acme pays for: 86 apps.')).toBeInTheDocument();
    for (const chip of [
      'All · 86',
      'Needs a look · 19',
      'Renewing soon · 7',
      'Overlapping tools · 5',
      'Cancelled · 0',
    ]) {
      expect(screen.getByRole('button', { name: chip })).toBeInTheDocument();
    }
    const table = await screen.findByRole('table');
    for (const col of [
      'App',
      'Owner',
      'Seats in use',
      'Yearly cost',
      'Renews',
      'What needs attention',
    ]) {
      expect(
        within(table).getByRole('columnheader', { name: new RegExp(col) }),
      ).toBeInTheDocument();
    }
    // Biggest yearly cost first
    expect(within(table).getAllByRole('row')[1]!).toHaveTextContent('Microsoft 365 E3');
    const salesforce = within(table).getAllByRole('row')[2]!;
    expect(salesforce).toHaveTextContent('Salesforce Sales Cloud');
    expect(salesforce).toHaveTextContent('176 of 200 · 88%');
    expect(salesforce).toHaveTextContent('₹42 L');
    expect(salesforce).toHaveTextContent('14 Jan 2027');
    expect(salesforce).toHaveTextContent('All good');
    expect(screen.getByText('Showing 25 of 86')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Read a contract with AI' })).toHaveAttribute(
      'href',
      '/m/acme/contracts/read',
    );
    expect(within(table).getByRole('link', { name: /Salesforce Sales Cloud/ })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/m\/acme\/subscriptions\//),
    );
  });

  it('a chip filters the list and the URL keeps it', async () => {
    const user = userEvent.setup();
    signInAs(dev);
    const { router } = await open();
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: 'Overlapping tools · 5' }));
    expect(await screen.findByText('Showing 5 of 5')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?filter=overlapping');
  });

  it('search finds by app or owner; no results offers "Show all apps"', async () => {
    const user = userEvent.setup();
    signInAs(dev);
    await open();
    await screen.findByRole('table');
    await user.type(screen.getByLabelText('Search by app or owner'), 'zoom');
    // Zoom Business and ZoomInfo
    expect(await screen.findByText('Showing 2')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Search by app or owner'));
    await user.type(screen.getByLabelText('Search by app or owner'), 'zzzz-nothing');
    expect(await screen.findByRole('heading', { name: 'No apps match' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all apps' }));
    expect(await screen.findByText('Showing 25 of 86')).toBeInTheDocument();
  });

  it('sends the search, chip, department, owner, sort and page size to the server', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get('/api/subscriptions', ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return HttpResponse.json({
          items: [],
          nextCursor: null,
          counts: {
            all: 86,
            renew60: 7,
            lowUse: 19,
            notApproved: 0,
            cancelled: 0,
            needsLook: 19,
            renewingSoon: 7,
            overlapping: 5,
          },
        });
      }),
    );
    signInAs(dev);
    const owner = MOCK_OWNERS[0]!;
    renderRoute(
      `/m/acme/subscriptions?q=zoom&filter=renewing-soon&dept=Sales&owner=${owner.id}&sort=-cost`,
    );
    await waitFor(() => expect(seen.length).toBeGreaterThan(0));
    const p = seen[0]!;
    expect(p.get('search')).toBe('zoom');
    expect(p.get('filter')).toBe('renew60');
    expect(p.get('dept')).toBe('Sales');
    expect(p.get('owner')).toBe(owner.id);
    expect(p.get('sort')).toBe('cost');
    expect(p.get('dir')).toBe('desc');
    expect(p.get('limit')).toBe('25');
    expect(p.get('cursor')).toBeNull();
  });

  it('the Owner select sits next to Department and filters by that person', async () => {
    const user = userEvent.setup();
    signInAs(dev);
    const { router } = await open();
    await screen.findByRole('table');
    await user.selectOptions(await screen.findByLabelText('Owner'), 'Priya N.');
    await waitFor(() => expect(router.state.location.search).toBe('?owner=u_priya'));
    const rows = within(await screen.findByRole('table'))
      .getAllByRole('row')
      .slice(1);
    expect(rows.length).toBeGreaterThan(0);
    rows.forEach((r) => expect(r).toHaveTextContent('Priya N.'));
  });

  it('scrolling to the end loads the next page with the cursor', async () => {
    let trigger: () => void = () => {};
    const original = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class {
      constructor(cb: IntersectionObserverCallback) {
        trigger = () =>
          cb(
            [{ isIntersecting: true } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
      }
      observe() {}
      disconnect() {}
      unobserve() {}
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;
    const cursors: (string | null)[] = [];
    server.use(
      http.get('/api/subscriptions', ({ request }) => {
        const c = new URL(request.url).searchParams.get('cursor');
        cursors.push(c);
        const page = c === null ? 0 : 1;
        return HttpResponse.json({
          items: [
            {
              id: `s${page}`,
              name: page === 0 ? 'First page app' : 'Second page app',
              category: 'Other',
              vendor: { id: 'v', name: 'Vendor' },
              plan: 'Standard',
              department: { id: 'd', name: 'Sales' },
              owner: null,
              seatsPaid: 10,
              seatsUsed30d: 5,
              yearlyCost: 100000,
              renewalDate: null,
              status: 'ACTIVE',
              attention: { kind: 'good', note: 'All good' },
            },
          ],
          nextCursor: page === 0 ? 'cursor-2' : null,
          counts: {
            all: 2,
            renew60: 0,
            lowUse: 0,
            notApproved: 0,
            cancelled: 0,
            needsLook: 0,
            renewingSoon: 0,
            overlapping: 0,
          },
        });
      }),
    );
    try {
      signInAs(dev);
      await open();
      expect(await screen.findByText('First page app')).toBeInTheDocument();
      expect(screen.queryByText('Second page app')).not.toBeInTheDocument();
      act(() => trigger());
      expect(await screen.findByText('Second page app')).toBeInTheDocument();
      expect(cursors).toEqual([null, 'cursor-2']);
      expect(screen.getByText('Showing 2 of 2')).toBeInTheDocument();
    } finally {
      globalThis.IntersectionObserver = original;
    }
  });

  it('Export downloads the server CSV with the filters on screen', async () => {
    const user = userEvent.setup();
    let asked: URLSearchParams | null = null;
    server.use(
      http.get('/api/subscriptions/export.csv', ({ request }) => {
        asked = new URL(request.url).searchParams;
        return new HttpResponse('App,Vendor\nZoom Business,Zoom\n', {
          headers: { 'Content-Type': 'text/csv' },
        });
      }),
    );
    const create = vi.fn(() => 'blob:export');
    URL.createObjectURL = create;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      signInAs(dev);
      await open('/m/acme/subscriptions?filter=renewing-soon&q=zoom');
      await screen.findByRole('table');
      await user.click(screen.getByRole('button', { name: 'Export' }));
      expect(await screen.findByText('Exported 1 app')).toBeInTheDocument();
      expect(asked).not.toBeNull();
      expect(asked!.get('filter')).toBe('renew60');
      expect(asked!.get('search')).toBe('zoom');
      expect(asked!.get('cursor')).toBeNull();
      expect(create).toHaveBeenCalledTimes(1);
      expect(click).toHaveBeenCalled();
    } finally {
      click.mockRestore();
    }
  });

  it('Import shows the checked file with its row errors, then commits the good rows', async () => {
    const user = userEvent.setup();
    let committed: unknown = null;
    server.use(
      http.post('/api/imports/subscriptions', () =>
        HttpResponse.json({
          importId: 'imp_sub_1',
          fileName: 'apps.csv',
          rowCount: 3,
          readyCount: 2,
          rows: [
            {
              row: 1,
              app: 'Notion',
              seats: 40,
              renewsOn: '2027-03-01',
              renewsText: '2027-03-01',
              problem: null,
            },
            {
              row: 2,
              app: 'Slack',
              seats: 80,
              renewsOn: '2027-04-01',
              renewsText: '2027-04-01',
              problem: null,
            },
            {
              row: 3,
              app: 'Figma',
              seats: null,
              renewsOn: null,
              renewsText: '31/02/2027',
              problem: 'Use the date format 2027-03-31',
            },
          ],
        }),
      ),
      http.post('/api/imports/:id/commit', async ({ request }) => {
        committed = await request.json();
        return HttpResponse.json({ added: 2 });
      }),
    );
    signInAs(dev);
    await open();
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: 'Import from spreadsheet' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import from spreadsheet' });
    await user.upload(
      within(dialog).getByLabelText('CSV or Excel file'),
      new File(['App,Seats\nNotion,40\n'], 'apps.csv', { type: 'text/csv' }),
    );
    expect(await within(dialog).findByText(/apps\.csv · 3 rows/)).toBeInTheDocument();
    // Shown in the table and in the phone cards (one of them is hidden by CSS)
    expect(
      within(dialog).getAllByText('Use the date format 2027-03-31', { exact: false }).length,
    ).toBeGreaterThan(0);
    expect(within(dialog).getByText(/1 needs a fix/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Import 2 apps' }));
    expect(await screen.findByText('2 apps were imported')).toBeInTheDocument();
    expect(committed).toEqual({ skipRows: [3] });
  });

  it('Add an app sends the chosen contract as a real file', async () => {
    const user = userEvent.setup();
    let contentType: string | null = null;
    let fileName: string | null = null;
    let data: { name?: string } = {};
    server.use(
      http.post('/api/subscriptions', async ({ request }) => {
        contentType = request.headers.get('content-type');
        const form = await request.formData();
        const file = form.get('contract');
        fileName = file instanceof File ? file.name : null;
        data = JSON.parse(String(form.get('data'))) as { name?: string };
        return HttpResponse.json(
          {
            id: 'new1',
            name: 'Linear',
            category: 'Other',
            vendor: 'Linear',
            plan: 'Business',
            department: 'Engineering',
            owner: null,
            seatsUsed: 0,
            seatsPaid: 40,
            yearlyCost: 120000,
            renewsOn: '2027-05-01',
            status: 'active',
            attention: { kind: 'good', note: 'New' },
          },
          { status: 201 },
        );
      }),
    );
    signInAs(dev);
    await open();
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: 'Add an app' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add an app' });
    await user.type(within(sheet).getByLabelText('App'), 'Linear');
    await user.type(within(sheet).getByLabelText('Vendor'), 'Linear');
    await user.type(within(sheet).getByLabelText('Plan'), 'Business');
    await user.type(within(sheet).getByLabelText('Seats you pay for'), '40');
    await user.type(within(sheet).getByLabelText('Price (₹)'), '120000');
    await user.type(within(sheet).getByLabelText('Renewal date'), '2027-05-01');
    await user.selectOptions(within(sheet).getByLabelText('Owner'), 'Arun K.');
    await user.selectOptions(within(sheet).getByLabelText('Department'), 'Engineering');
    await user.upload(
      within(sheet).getByLabelText('Contract (optional)'),
      new File(['%PDF-1.4'], 'linear-msa.pdf', { type: 'application/pdf' }),
    );
    await user.click(within(sheet).getByRole('button', { name: 'Add app' }));
    expect(await screen.findByText('Linear was added')).toBeInTheDocument();
    expect(contentType).toMatch(/^multipart\/form-data/);
    expect(fileName).toBe('linear-msa.pdf');
    expect(data.name).toBe('Linear');
  });

  it('ticking rows shows the bulk bar; Change owner moves them', async () => {
    const user = userEvent.setup();
    signInAs(dev);
    await open();
    const table = await screen.findByRole('table');
    await user.click(within(table).getByRole('checkbox', { name: 'Select Zoom Business' }));
    expect(await screen.findByText('1 selected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Change owner' }));
    await user.selectOptions(await screen.findByLabelText('New owner'), 'Priya N.');
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Change owner' }));
    expect(await screen.findByText(/now owned by Priya N\./)).toBeInTheDocument();
  });

  it('a viewer can read but never sees add, import or tick boxes', async () => {
    signInAs(dev, 'VIEWER');
    await open();
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: 'Add an app' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Import from spreadsheet' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument();
  });

  it('an app owner can tick apps but only change owners of their own', async () => {
    const user = userEvent.setup();
    signInAs(dev, 'APP_OWNER');
    await open();
    const table = await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: 'Add an app' })).not.toBeInTheDocument();
    await user.click(within(table).getByRole('checkbox', { name: 'Select Zoom Business' }));
    expect(await screen.findByText('1 selected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change owner' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export selected apps' })).toBeInTheDocument();
  });

  it('Add an app checks the form, then adds it', async () => {
    const user = userEvent.setup();
    signInAs(dev);
    await open();
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: 'Add an app' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add an app' });
    await user.click(within(sheet).getByRole('button', { name: 'Add app' }));
    expect(await within(sheet).findByText('Enter the app name')).toBeInTheDocument();
    expect(within(sheet).getByText('Enter how many seats you pay for')).toBeInTheDocument();

    await user.type(within(sheet).getByLabelText('App'), 'Linear');
    await user.type(within(sheet).getByLabelText('Vendor'), 'Linear');
    await user.type(within(sheet).getByLabelText('Plan'), 'Business');
    await user.type(within(sheet).getByLabelText('Seats you pay for'), '40');
    await user.type(within(sheet).getByLabelText('Price (₹)'), '120000');
    await user.type(within(sheet).getByLabelText('Renewal date'), '2027-05-01');
    await user.selectOptions(within(sheet).getByLabelText('Owner'), 'Arun K.');
    await user.selectOptions(within(sheet).getByLabelText('Department'), 'Engineering');
    await user.click(within(sheet).getByRole('button', { name: 'Add app' }));
    expect(await screen.findByText('Linear was added')).toBeInTheDocument();
  });

  it('a company with no apps shows one clear next action', async () => {
    // An admin can add apps (in Zenith this account is normally Finance)
    signInAs(multi, 'ADMIN');
    await open('/m/zenith/subscriptions');
    expect(await screen.findByRole('heading', { name: 'No apps yet' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Add an app/ }).length).toBeGreaterThan(0);
  });
});
