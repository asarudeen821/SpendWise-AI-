import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { server } from '@/mocks/server';
import { session, setLastCompanySlug } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { renderRoute } from '@/test/renderRoute';

const dev = mockAccounts['dev@consultant.app']!;
const newbie = mockAccounts['new@consultant.app']!;

function signInAs(account: typeof dev) {
  session.signIn({
    accessToken: `t-${account.user.id}`,
    user: account.user,
    memberships: account.memberships,
  });
}

async function sendTicket(user: ReturnType<typeof userEvent.setup>, message: string) {
  const box = screen.getByLabelText('Tell us what happened');
  await user.clear(box);
  await user.type(box, message);
  await user.click(screen.getByRole('button', { name: 'Send message' }));
}

describe('Help & support', () => {
  it('a ticket records the page the user came from and their company', async () => {
    const user = userEvent.setup();
    let sent: { browser: unknown; company: string | null } | undefined;
    server.use(
      http.post('/api/support/tickets', async ({ request }) => {
        // Read a copy and return nothing, so the normal mock handler still answers
        const form = await request.clone().formData();
        sent = {
          browser: JSON.parse(String(form.get('browser'))),
          company: request.headers.get('X-Merchant-Id'),
        };
        return undefined;
      }),
    );
    signInAs(dev);
    renderRoute('/m/acme/overview');

    const sidebar = await screen.findByRole('complementary', { name: 'Sidebar' });
    await user.click(within(sidebar).getByRole('link', { name: 'Help & support' }));
    await screen.findByText('Still stuck? Ask a person');
    await sendTicket(user, 'The Adobe seat count shows 120 but we have 110.');

    await waitFor(() => expect(sent).toBeDefined());
    expect(sent!.browser).toMatchObject({ path: '/m/acme/overview' });
    expect(sent!.company).toBe('c_acme');
  });

  it('has the same top bar as company pages: company switcher, search, notifications, account', async () => {
    signInAs(dev);
    setLastCompanySlug('acme');
    renderRoute('/help');

    const banner = await screen.findByRole('banner');
    expect(
      within(banner).getByRole('button', { name: /Company: Acme Corp\. Switch company/ }),
    ).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: 'Search pages' })).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: /Notifications/ })).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: 'Account menu' })).toBeInTheDocument();
    // The company is the one sent as X-Merchant-Id (notifications, tickets)
    await waitFor(() => expect(session.getCompanyId()).toBe('c_acme'));
  });

  it('shows guides, FAQs and glossary from the API', async () => {
    signInAs(dev);
    renderRoute('/help');

    expect(await screen.findByText('Getting started with SpendWise')).toBeInTheDocument();
    expect(screen.getByText('Why do the seat counts differ from my invoice?')).toBeInTheDocument();
    expect(screen.getByText('Utilisation')).toBeInTheDocument();
    // The first FAQ is open and its answer is loaded from /api/help/articles/:slug
    expect(await screen.findByText(/where unused-seat savings come from/)).toBeInTheDocument();
  });

  it("search finds 'notice date'", async () => {
    const user = userEvent.setup();
    signInAs(dev);
    renderRoute('/help');
    await screen.findByText('Getting started with SpendWise');

    await user.type(screen.getByLabelText('Search help articles'), 'notice date');

    await waitFor(() =>
      expect(screen.queryByText('Getting started with SpendWise')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Notice date')).toBeInTheDocument();
    expect(screen.getByText('Reading the savings page')).toBeInTheDocument();
    expect(screen.queryByText('Who can approve a saving?')).not.toBeInTheDocument();
  });

  it('says so when nothing matches, and Clear search brings everything back', async () => {
    const user = userEvent.setup();
    signInAs(dev);
    renderRoute('/help');
    await screen.findByText('Getting started with SpendWise');

    await user.type(screen.getByLabelText('Search help articles'), 'zebra');
    const empty = (await screen.findByRole('heading', { name: /No help articles match/ }))
      .parentElement!;
    // The empty state's own button (the search box has a small clear button too)
    await user.click(within(empty).getByRole('button', { name: 'Clear search' }));
    expect(await screen.findByText('Getting started with SpendWise')).toBeInTheDocument();
  });

  it('ticket validation: a too-short message is not sent', async () => {
    const user = userEvent.setup();
    signInAs(dev);
    renderRoute('/help');
    await screen.findByText('Still stuck? Ask a person');

    await sendTicket(user, 'help');
    expect(await screen.findByText(/at least 10 characters/)).toBeInTheDocument();
    expect(screen.queryByText(/Your ticket number is/)).not.toBeInTheDocument();
  });

  it('sends a ticket and shows its SW- number', async () => {
    const user = userEvent.setup();
    signInAs(dev);
    renderRoute('/help');
    await screen.findByText('Still stuck? Ask a person');

    await user.selectOptions(screen.getByLabelText('What is it about?'), 'DATA_SYNC');
    await sendTicket(user, 'The Adobe seat count shows 120 but we have 110.');
    expect(await screen.findByText('SW-10423')).toBeInTheDocument();
  });

  it('rate limit: the 6th ticket in an hour is refused', async () => {
    const user = userEvent.setup();
    signInAs(dev);
    renderRoute('/help');
    await screen.findByText('Still stuck? Ask a person');

    for (let i = 0; i < 5; i++) {
      await sendTicket(user, `Ticket number ${i + 1} about seat counts.`);
      expect(await screen.findByText(`SW-${10423 + i}`)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Send another' }));
    }

    await sendTicket(user, 'One more ticket about seat counts.');
    expect(await screen.findByText(/Too many support requests/)).toBeInTheDocument();
  });

  it('works without a company: a plain top bar with a way to choose one', async () => {
    signInAs(newbie);
    renderRoute('/help');

    const banner = await screen.findByRole('banner');
    expect(within(banner).getByRole('link', { name: 'Choose a company' })).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: 'Account menu' })).toBeInTheDocument();
    expect(await screen.findByText('Getting started with SpendWise')).toBeInTheDocument();
  });
});
