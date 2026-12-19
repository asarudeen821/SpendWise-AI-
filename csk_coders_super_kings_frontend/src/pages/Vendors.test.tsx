import { fireEvent, render, screen, within } from '@testing-library/react';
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

const table = () => screen.getByRole('table');
const detail = async (name: string) =>
  (await screen.findByRole('heading', { level: 2, name })).closest('div.grid')! as HTMLElement;

describe('Vendors', () => {
  it('shows the design board: totals, vendors by spend, and the biggest vendor', async () => {
    signInAs('ADMIN');
    renderRoute('/m/acme/vendors');

    expect(await screen.findByRole('heading', { level: 1, name: 'Vendors' })).toBeInTheDocument();
    expect(
      screen.getByText(/Who you buy software from, how much you spend with each/),
    ).toBeInTheDocument();

    const totals = await screen.findByRole('region', { name: 'Vendor totals' });
    expect(within(totals).getByText('41')).toBeInTheDocument();
    expect(within(totals).getByText('86 subscriptions')).toBeInTheDocument();
    expect(within(totals).getByText('₹2.84 Cr')).toBeInTheDocument();
    expect(within(totals).getByText('Renewing in 60 days')).toBeInTheDocument();
    expect(within(totals).getByText('5 vendors')).toBeInTheDocument();
    expect(within(totals).getByText('₹62.9 L at stake')).toBeInTheDocument();

    const rows = within(table()).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(8);
    expect(rows[0]).toHaveTextContent('Microsoft');
    expect(rows[0]).toHaveTextContent('₹69.3 L');
    expect(rows[0]).toHaveTextContent('+6%');
    expect(rows[5]).toHaveTextContent('Zoom');
    expect(rows[5]).toHaveTextContent('-12%');
    expect(screen.getByText('Showing top 8 of 41 vendors by spend')).toBeInTheDocument();

    const panel = await detail('Microsoft');
    expect(
      within(panel).getByText('₹69.3 L a year · 24% of all software spend'),
    ).toBeInTheDocument();
    expect(
      await within(panel).findByText(
        /26 of 1,650 Microsoft 365 E3 seats are not assigned to anyone/,
      ),
    ).toBeInTheDocument();
    expect(within(panel).getByText('Spend over 4 years')).toBeInTheDocument();
    expect(within(panel).getByText(/: ₹69.3 L$/)).toBeInTheDocument();
    expect(
      within(panel).getByRole('link', { name: /Microsoft 365 E3 · 1,650 seats/ }),
    ).toHaveAttribute('href', '/m/acme/subscriptions/v-a-ms365');
    expect(
      within(panel).getByRole('link', { name: /Enterprise agreement EA-2291/ }),
    ).toHaveAttribute('href', '/m/acme/contracts?contract=c-ea2291');
    expect(within(panel).getByText(/Ritu Sharma, account manager/)).toBeInTheDocument();
    expect(
      within(panel).getByRole('link', { name: /Reclaim unused Microsoft 365 E3 seats/ }),
    ).toBeInTheDocument();
  });

  it('vendor names are keyboard buttons that open the vendor and put it in the URL', async () => {
    const user = userEvent.setup();
    signInAs('VIEWER');
    const { router } = renderRoute('/m/acme/vendors');
    const salesforce = await within(await screen.findByRole('table')).findByRole('button', {
      name: 'Salesforce',
    });
    salesforce.focus();
    await user.keyboard('{Enter}');
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Salesforce' }),
    ).toBeInTheDocument();
    expect(router.state.location.search).toBe('?vendor=v-salesforce');
    expect(salesforce).toHaveAttribute('aria-current', 'true');
  });

  it('Show all lists every vendor', async () => {
    const user = userEvent.setup();
    signInAs('VIEWER');
    renderRoute('/m/acme/vendors');
    await user.click(await screen.findByRole('button', { name: 'Show all 41' }));
    expect(within(table()).getAllByRole('row')).toHaveLength(42);
    expect(screen.getByText('Showing all 41 vendors by spend')).toBeInTheDocument();
  });

  it('search finds vendors by their apps, and an empty search offers to clear it', async () => {
    const user = userEvent.setup();
    signInAs('VIEWER');
    renderRoute('/m/acme/vendors');
    const box = await screen.findByRole('searchbox', { name: 'Search vendors or apps' });
    await user.type(box, 'jira');
    expect(await screen.findByText('1 vendor matches “jira”')).toBeInTheDocument();
    expect(within(table()).getByRole('button', { name: 'Atlassian' })).toBeInTheDocument();

    await user.clear(box);
    await user.type(box, 'nothing like this');
    expect(await screen.findByText('No vendors match “nothing like this”')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Clear search' })[1]!);
    expect(await screen.findByText('Showing top 8 of 41 vendors by spend')).toBeInTheDocument();
  });

  it('hides actions a role cannot use', async () => {
    signInAs('VIEWER');
    const viewer = renderRoute('/m/acme/vendors');
    let panel = await detail('Microsoft');
    expect(within(panel).queryByRole('button', { name: 'Merge' })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /Edit contact/ })).not.toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: 'Write a new tip' }),
    ).not.toBeInTheDocument();
    viewer.unmount();

    signInAs('PROCUREMENT');
    const procurement = renderRoute('/m/acme/vendors');
    panel = await detail('Microsoft');
    expect(
      within(panel).getByRole('button', { name: 'Edit contact at Microsoft' }),
    ).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Merge' })).not.toBeInTheDocument();
    procurement.unmount();

    signInAs('ADMIN');
    renderRoute('/m/acme/vendors');
    panel = await detail('Microsoft');
    expect(within(panel).getByRole('button', { name: 'Merge' })).toBeInTheDocument();
    expect(
      await within(panel).findByRole('button', { name: 'Write a new tip' }),
    ).toBeInTheDocument();
  });

  it('saving a contact shows a toast with Undo', async () => {
    const user = userEvent.setup();
    signInAs('PROCUREMENT');
    render(<Toaster />);
    renderRoute('/m/acme/vendors?vendor=v-zoom');
    const panel = await detail('Zoom');
    await user.click(within(panel).getByRole('button', { name: 'Edit contact at Zoom' }));
    const dialog = await screen.findByRole('dialog', { name: 'Contact at Zoom' });
    const name = within(dialog).getByLabelText('Account manager');
    await user.clear(name);
    await user.type(name, 'Asha Verma');
    await user.click(within(dialog).getByRole('button', { name: 'Save contact' }));

    expect(await screen.findByText('Contact saved for Zoom')).toBeInTheDocument();
    expect(await screen.findByText(/Asha Verma, account manager/)).toBeInTheDocument();
    // sonner calls setPointerCapture on pointer down, which jsdom lacks: a plain click is enough here
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText(/Karan Malhotra, account manager/)).toBeInTheDocument();
  });

  it('an invalid email is explained next to the field', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    renderRoute('/m/acme/vendors?vendor=v-zoom');
    await user.click(
      within(await detail('Zoom')).getByRole('button', { name: 'Edit contact at Zoom' }),
    );
    const dialog = await screen.findByRole('dialog');
    const email = within(dialog).getByLabelText('Email');
    await user.clear(email);
    await user.type(email, 'not-an-email');
    await user.click(within(dialog).getByRole('button', { name: 'Save contact' }));
    expect(await within(dialog).findByText('Enter a valid email')).toBeInTheDocument();
    expect(email).toHaveAttribute('aria-invalid', 'true');
  });

  it('merging moves the duplicate into the vendor kept and opens it', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    const { router } = renderRoute('/m/acme/vendors?vendor=v-miro');
    await user.click(within(await detail('Miro')).getByRole('button', { name: 'Merge' }));
    const dialog = await screen.findByRole('dialog', { name: 'Merge Miro into another vendor' });
    await user.click(within(dialog).getByRole('button', { name: 'Merge' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Choose the vendor to keep');

    await user.selectOptions(within(dialog).getByLabelText('Vendor to keep'), 'Atlassian');
    await user.click(within(dialog).getByRole('button', { name: 'Merge into Atlassian' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Atlassian' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('?vendor=v-atlassian');
    expect(await screen.findByText('40')).toBeInTheDocument(); // vendor count in the totals
    expect(within(table()).queryByRole('button', { name: 'Miro' })).not.toBeInTheDocument();
  });

  it('an error offers Try again, which recovers', async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(
      http.get('/api/vendors', () => {
        if (!fail) return undefined;
        return HttpResponse.json(
          { error: { code: 'SERVER_ERROR', message: 'Down' } },
          { status: 500 },
        );
      }),
    );
    signInAs('VIEWER');
    renderRoute('/m/acme/vendors');
    expect(
      await screen.findByText("We couldn't load your vendors.", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('region', { name: 'Vendor totals' })).toBeInTheDocument();
  });

  it('a company with no vendors yet shows one clear next action', async () => {
    session.signIn({ accessToken: 't', user: multi.user, memberships: multi.memberships });
    renderRoute('/m/zenith/vendors');
    expect(await screen.findByRole('heading', { name: 'No vendors yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add subscriptions' })).toHaveAttribute(
      'href',
      '/m/zenith/subscriptions',
    );
  });
});
