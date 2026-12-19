import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { renderRoute } from '@/test/renderRoute';

const multi = mockAccounts['multi@consultant.app']!;
const dev = mockAccounts['dev@consultant.app']!;

function signInAs(account: typeof multi) {
  // A token the mock server accepts, as GET /onboarding (Getting started) checks it like the real server
  const accessToken = `mock-access.${btoa(account.user.email)}.1`;
  session.signIn({ accessToken, user: account.user, memberships: account.memberships });
}

const greeting = /^Good (morning|afternoon|evening), /;

describe('Overview', () => {
  it('shows every section with the design board numbers, in order', async () => {
    signInAs(dev);
    renderRoute('/m/acme/overview');

    expect(await screen.findByRole('heading', { name: greeting })).toHaveTextContent(', Dev');
    expect(await screen.findByText('Your 5 big questions, answered')).toBeInTheDocument();
    expect(screen.getByText('86 apps · ₹2.84 Cr a year')).toBeInTheDocument();
    expect(screen.getByText('3,412 of 4,180 seats in use (82%)')).toBeInTheDocument();
    expect(screen.getByText('412 seats unused · ₹14.2 L')).toBeInTheDocument();
    expect(screen.getByText('7 in 60 days · 2 need a decision')).toBeInTheDocument();
    expect(screen.getByText('₹38.6 L a year (13.6%)')).toBeInTheDocument();

    expect(await screen.findByText('Your next steps')).toBeInTheDocument();
    // Getting started is the server's checklist: Acme has everything but a logo
    expect(await screen.findByText('4 of 5')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add your company details' })).toHaveAttribute(
      'href',
      '/m/acme/settings',
    );
    expect(screen.getByText('Send your first savings idea')).toHaveClass('line-through');
    expect(screen.getByText('Where money is wasted')).toBeInTheDocument();
    expect(screen.getByText('Savings progress')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '₹4.8 L' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See execution tasks' })).toBeInTheDocument();
  });

  it('a waste bar opens Savings ideas filtered to it', async () => {
    signInAs(dev);
    renderRoute('/m/acme/overview');
    const bar = await screen.findByRole('link', { name: /Seats nobody uses/ });
    expect(bar).toHaveAttribute('href', '/m/acme/savings-ideas?waste=unused');
  });

  it('clicking the leavers bar lands on Savings ideas showing only those ideas, with a chip', async () => {
    const user = userEvent.setup();
    signInAs(dev);
    const { router } = renderRoute('/m/acme/overview');
    await user.click(await screen.findByRole('link', { name: /People who have left/ }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Savings ideas' }),
    ).toBeInTheDocument();
    expect(router.state.location.search).toBe('?waste=leavers');
    expect(
      await screen.findByRole('button', { name: 'Remove filter: People who have left' }),
    ).toHaveTextContent('Showing: People who have left ×');
    const titles = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(titles).toEqual(['Remove 120 seats held by people who left']);
  });

  it('hides approval actions from a viewer instead of disabling them', async () => {
    signInAs({ ...dev, memberships: [{ ...dev.memberships[0]!, role: 'VIEWER' }] });
    renderRoute('/m/acme/overview');
    await screen.findByText('Your next steps');
    expect(screen.queryByRole('link', { name: 'Open approvals' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See saving' })).toBeInTheDocument();
  });

  it('switching company stays on Overview and shows that company’s numbers', async () => {
    const user = userEvent.setup();
    signInAs(multi);
    const { router } = renderRoute('/m/acme/overview');
    await screen.findByText('86 apps · ₹2.84 Cr a year');

    await user.click(screen.getAllByRole('button', { name: /Switch company/ })[0]!);
    const menu = await screen.findByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: /Nova Retail/ }));

    expect(await screen.findByText('52 apps · ₹1.26 Cr a year')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/m/nova/overview');
  });

  it('a company with nothing uploaded shows one clear next action', async () => {
    signInAs(multi);
    renderRoute('/m/zenith/overview');
    expect(
      await screen.findByRole('heading', { name: 'No subscriptions yet' }),
    ).toBeInTheDocument();
    // The empty card and the first next step both point at the upload page
    const uploads = screen.getAllByRole('link', { name: 'Upload subscriptions' });
    for (const link of uploads) expect(link).toHaveAttribute('href', '/m/zenith/subscriptions');
  });

  it('bell shows the unread count and Mark all read clears it', async () => {
    const user = userEvent.setup();
    signInAs(dev);
    renderRoute('/m/acme/overview');
    await user.click(await screen.findByRole('button', { name: 'Notifications, 4 unread' }));
    await user.click(await screen.findByRole('button', { name: 'Mark all read' }));
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('Sign out of all devices asks first and explains what it does', async () => {
    const user = userEvent.setup();
    signInAs(dev);
    renderRoute('/m/acme/overview');
    await user.click(await screen.findByRole('button', { name: 'Account menu' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Sign out of all devices' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign out of all devices?' });
    expect(dialog).toHaveTextContent('every phone, laptop and browser');
  });
});
