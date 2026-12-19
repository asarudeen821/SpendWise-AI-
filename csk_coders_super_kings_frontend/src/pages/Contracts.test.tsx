import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import { afterAll, beforeAll, vi } from 'vitest';
import type { Role } from '@/api/auth';
import { formatContractValue, noticeText } from '@/components/contracts/contractFormat';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

/*
 * jsdom's FormData and File can't be sent through Node's fetch, so uploads would never reach the
 * mock server. Use Node's own classes in this file, as a browser would (same as Onboarding.test).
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

const dev = mockAccounts['dev@consultant.app']!;
const multi = mockAccounts['multi@consultant.app']!;

function signInAs(role: Role) {
  session.signIn({
    accessToken: 't',
    user: dev.user,
    memberships: [{ ...dev.memberships[0]!, role }],
  });
}

const table = () => screen.getByRole('table');
const rows = () => within(table()).getAllByRole('row').slice(1);
const row = (name: string) => rows().find((r) => within(r).queryByText(name))!;
const totals = () => screen.findByRole('region', { name: 'Contract totals' });

describe('contract formatting', () => {
  it('value a year reads as on the board', () => {
    expect(formatContractValue(270_000)).toBe('₹2.7 L');
    expect(formatContractValue(4_200_000)).toBe('₹42.0 L');
    expect(formatContractValue(26_100_000)).toBe('₹2.61 Cr');
    expect(formatContractValue(45_000)).toBe('₹45,000');
  });

  it('the last day to change: tomorrow, a countdown, passed, or the full date', () => {
    expect(noticeText('2026-12-04', 1).text).toBe('Tomorrow, 4 Dec');
    expect(noticeText('2026-12-04', 0).text).toBe('Today, 4 Dec');
    expect(noticeText('2026-12-15', 12)).toMatchObject({
      text: '15 Dec · in 12 days',
      tone: 'danger',
    });
    expect(noticeText('2026-12-20', 17)).toMatchObject({
      text: '20 Dec · in 17 days',
      tone: 'normal',
    });
    expect(noticeText('2026-11-30', -4)).toMatchObject({ text: '30 Nov · passed', tone: 'danger' });
    expect(noticeText('2027-01-29', 56).text).toBe('29 Jan 2027');
  });
});

describe('Contracts', () => {
  it('shows the design board: figures, chips, the first 8 contracts and the footnote', async () => {
    signInAs('ADMIN');
    renderRoute('/m/acme/contracts');

    expect(await screen.findByRole('heading', { level: 1, name: 'Contracts' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'All your software contracts in one place: what you signed, when it ends, the last day to change it, and the document itself.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Read a contract with AI' })).toHaveAttribute(
      'href',
      '/m/acme/contracts/read',
    );

    const kpis = await totals();
    expect(within(kpis).getByText('63')).toBeInTheDocument();
    expect(within(kpis).getByText('₹2.61 Cr a year in total')).toBeInTheDocument();
    expect(within(kpis).getByText('Last day to change in 30 days')).toBeInTheDocument();
    expect(within(kpis).getByText('4')).toBeInTheDocument();
    expect(within(kpis).getByText('2 need a decision now')).toBeInTheDocument();
    expect(within(kpis).getByText('57 of 63')).toBeInTheDocument();
    expect(within(kpis).getByText('Renew unless you act')).toBeInTheDocument();
    expect(within(kpis).getByText('5')).toBeInTheDocument();
    expect(within(kpis).getByText('Upload so AI can read them')).toBeInTheDocument();

    const chips = screen.getByRole('group', { name: 'Show contracts' });
    expect(
      within(chips)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['All · 63', 'Decide now · 2', 'Change in approval · 2', 'Document missing · 5']);
    expect(within(chips).getByRole('button', { name: 'All · 63' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      screen.getByRole('searchbox', { name: 'Search by app, vendor or PO number' }),
    ).toBeInTheDocument();

    expect(
      within(table())
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual([
      'Contract',
      'Value a year',
      'Ends',
      'Last day to change',
      'Auto-renews',
      'Document',
      'Status',
    ]);
    expect(rows()).toHaveLength(8);
    expect(
      rows().map((r) => within(r).getAllByRole('cell')[0]!.querySelector('p')!.textContent),
    ).toEqual([
      'DocuSign Business',
      'Salesforce Sales Cloud',
      'Zoom Business',
      'Adobe Creative Cloud',
      'Miro Business',
      'Figma Organization',
      'Microsoft 365 E3',
      'Jira Software',
    ]);

    const docusign = row('DocuSign Business');
    expect(docusign).toHaveTextContent('DocuSign · PO-2025-0611');
    expect(docusign).toHaveTextContent('₹2.7 L');
    expect(docusign).toHaveTextContent(/Tomorrow, \d{1,2} \w{3}/);
    expect(
      within(docusign).getByRole('button', { name: 'Open DocuSign_2025.pdf' }),
    ).toBeInTheDocument();
    expect(within(docusign).getByText('Decide now')).toBeInTheDocument();

    expect(row('Salesforce Sales Cloud')).toHaveTextContent('₹42.0 L');
    expect(row('Salesforce Sales Cloud')).toHaveTextContent('· in 12 days');
    expect(row('Zoom Business')).toHaveTextContent('· passed');
    expect(within(row('Adobe Creative Cloud')).getByText('Change in approval')).toBeInTheDocument();
    expect(row('Adobe Creative Cloud')).toHaveTextContent('Adobe via Softline · PO-2025-0418');
    expect(row('Miro Business')).toHaveTextContent('· in 17 days');
    expect(
      within(row('Miro Business')).getByRole('button', {
        name: 'Upload the document for Miro Business',
      }),
    ).toHaveTextContent('Missing · upload');
    expect(within(row('Figma Organization')).getByText('Document missing')).toBeInTheDocument();
    const ms = row('Microsoft 365 E3');
    expect(ms).toHaveTextContent('₹69.3 L');
    expect(ms).toHaveTextContent('No (needs signing)');
    expect(within(ms).getByText('Active')).toBeInTheDocument();

    expect(screen.getByText(/^Showing 8 of 63 contracts · /)).toHaveTextContent(
      'end date minus the notice period in the contract',
    );
  });

  it('chips filter the list and go in the URL; the figures filter too', async () => {
    const user = userEvent.setup();
    signInAs('VIEWER');
    const { router } = renderRoute('/m/acme/contracts');
    await totals();

    await user.click(screen.getByRole('button', { name: 'Document missing · 5' }));
    expect(router.state.location.search).toBe('?filter=missingDocument');
    expect(await screen.findByText(/^Showing 5 of 5 contracts/)).toBeInTheDocument();
    expect(rows().every((r) => within(r).queryByText('Document missing'))).toBe(true);

    await user.click(screen.getByRole('button', { name: /Last day to change in 30 days/ }));
    expect(router.state.location.search).toBe('?filter=notice30');
    expect(await screen.findByText(/^Showing 4 of 4 contracts/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'All · 63' }));
    expect(router.state.location.search).toBe('');
    expect(await screen.findByText(/^Showing 8 of 63 contracts/)).toBeInTheDocument();
  });

  it('search finds a PO number; no match offers to show all', async () => {
    const user = userEvent.setup();
    signInAs('VIEWER');
    renderRoute('/m/acme/contracts');
    await totals();
    const search = screen.getByRole('searchbox', { name: 'Search by app, vendor or PO number' });

    await user.type(search, 'EA-2291');
    expect(
      await screen.findByText(/^Showing 1 of 1 contract /, {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(rows()[0]).toHaveTextContent('Microsoft 365 E3');

    await user.clear(search);
    await user.type(search, 'nothing like this');
    expect(
      await screen.findByText('No contracts match “nothing like this”', {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all contracts' }));
    expect(await screen.findByText(/^Showing 8 of 63 contracts/)).toBeInTheDocument();
  });

  it('Show all lists every contract', async () => {
    const user = userEvent.setup();
    signInAs('VIEWER');
    renderRoute('/m/acme/contracts');
    await totals();
    await user.click(screen.getByRole('button', { name: 'Show all 63' }));
    expect(rows()).toHaveLength(63);
  });

  it('a link from Vendors highlights the contract', async () => {
    signInAs('VIEWER');
    renderRoute('/m/acme/contracts?contract=c-ea2291');
    await totals();
    expect(row('Microsoft 365 E3')).toHaveAttribute('aria-current', 'true');
  });

  it.each(['VIEWER', 'APP_OWNER'] as const)('%s sees no add or upload actions', async (role) => {
    signInAs(role);
    renderRoute('/m/acme/contracts');
    await totals();
    // App owners may read a contract with AI (and save it to their own apps); viewers may not.
    const reader = screen.queryByRole('link', { name: 'Read a contract with AI' });
    if (role === 'APP_OWNER') expect(reader).toBeInTheDocument();
    else expect(reader).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add a contract/ })).not.toBeInTheDocument();
    expect(within(row('Miro Business')).getByText('Missing')).toBeInTheDocument();
    expect(
      within(row('Miro Business')).queryByRole('button', { name: /Upload the document/ }),
    ).not.toBeInTheDocument();
    // Reading the document is for everyone.
    expect(
      within(row('DocuSign Business')).getByRole('button', { name: 'Download DocuSign_2025.pdf' }),
    ).toBeInTheDocument();
  });

  it.each(['OWNER', 'ADMIN', 'FINANCE', 'PROCUREMENT'] as const)(
    '%s can add and upload',
    async (role) => {
      signInAs(role);
      renderRoute('/m/acme/contracts');
      await totals();
      expect(screen.getByRole('link', { name: 'Read a contract with AI' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Add a contract/ })).toBeInTheDocument();
    },
  );

  it('uploading a missing document clears it and shows a toast', async () => {
    const user = userEvent.setup();
    signInAs('PROCUREMENT');
    renderRoute('/m/acme/contracts');
    render(<Toaster />);
    await totals();

    await user.click(
      within(row('Miro Business')).getByRole('button', {
        name: 'Upload the document for Miro Business',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Upload the document' });
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(within(dialog).getByText('Choose the signed PDF')).toBeInTheDocument();

    const input = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(
      input,
      new File(['%PDF-1.4'], 'Miro_Order_Form.pdf', { type: 'application/pdf' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));

    expect(await screen.findByText('Document uploaded for Miro Business')).toBeInTheDocument();
    expect(
      await within(row('Miro Business')).findByRole('button', { name: 'Open Miro_Order_Form.pdf' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Document missing · 4' })).toBeInTheDocument();
  });

  it('a file that is not a PDF is explained in place', async () => {
    const user = userEvent.setup({ applyAccept: false });
    signInAs('ADMIN');
    renderRoute('/m/acme/contracts');
    await totals();
    await user.click(
      within(row('Figma Organization')).getByRole('button', { name: /Upload the document/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Upload the document' });
    const input = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    expect(within(dialog).getByText('Choose a PDF file')).toBeInTheDocument();
  });

  it('adding a contract by hand shows it, highlighted, with a toast', async () => {
    const user = userEvent.setup();
    signInAs('FINANCE');
    const { router } = renderRoute('/m/acme/contracts');
    render(<Toaster />);
    await totals();

    await user.click(screen.getByRole('button', { name: /Add a contract/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a contract' });
    await user.click(within(dialog).getByRole('button', { name: 'Add contract' }));
    expect(within(dialog).getByText('Choose the vendor')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter the end date')).toBeInTheDocument();

    const vendor = within(dialog).getByLabelText('Vendor');
    await within(vendor).findByRole('option', { name: 'Microsoft' });
    await user.selectOptions(vendor, 'Microsoft');
    await user.type(
      within(dialog).getByLabelText('Contract name or PO number (optional)'),
      'PO-2026-0101',
    );
    await user.type(within(dialog).getByLabelText('Start date'), '2026-04-01');
    await user.type(within(dialog).getByLabelText('End date'), '2028-03-31');
    await user.clear(within(dialog).getByLabelText('Notice period (days)'));
    await user.type(within(dialog).getByLabelText('Notice period (days)'), '60');
    await user.type(within(dialog).getByLabelText('Contract value (₹)'), '1250000');
    await user.click(within(dialog).getByRole('button', { name: 'Add contract' }));

    expect(await screen.findByText('Contract added: PO-2026-0101')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?contract=c-new-1');
    expect(await screen.findByRole('button', { name: 'All · 64' })).toBeInTheDocument();
  });

  it('an error offers Try again, which recovers', async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(
      http.get('/api/contracts', () => {
        if (!fail) return undefined;
        return HttpResponse.json(
          { error: { code: 'SERVER_ERROR', message: 'Down' } },
          { status: 500 },
        );
      }),
    );
    signInAs('VIEWER');
    renderRoute('/m/acme/contracts');
    expect(
      await screen.findByText("We couldn't load your contracts.", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await totals()).toBeInTheDocument();
  });

  it('a company with no contracts shows one clear next action', async () => {
    session.signIn({ accessToken: 't', user: multi.user, memberships: multi.memberships });
    renderRoute('/m/zenith/contracts');
    expect(await screen.findByRole('heading', { name: 'No contracts yet' })).toBeInTheDocument();
  });
});
