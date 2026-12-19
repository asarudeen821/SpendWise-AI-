import { screen, within } from '@testing-library/react';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { renderRoute } from '@/test/renderRoute';

const dev = mockAccounts['dev@consultant.app']!;

describe('company sidebar', () => {
  beforeEach(() => {
    session.signIn({ accessToken: 't', user: dev.user, memberships: dev.memberships });
  });

  it("shows the board's nav in order, with counts, and marks the current page", async () => {
    renderRoute('/m/acme/ask');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    // Counts arrive after the first paint
    expect(await within(nav).findByText('4,180')).toBeInTheDocument();

    const labels = within(nav)
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(labels).toEqual([
      'Overview',
      'Ask SpendWiseAI',
      'Subscriptions86',
      'Applications94',
      'Vendors41',
      'Contracts63',
      'Licences4,180',
      'People4,210',
      'Usage analytics',
      'Recommendations24',
      'Approvals3',
      'Execution5',
      'Renewals7',
      'Integrations1 issue',
      'Reports & alerts',
    ]);

    expect(within(nav).getByRole('link', { name: /Ask SpendWise/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('shows the company card and the footer actions', async () => {
    renderRoute('/m/acme/overview');
    const sidebar = await screen.findByRole('complementary', { name: 'Sidebar' });
    expect(
      within(sidebar).getByRole('button', { name: 'Company: Acme Corp. Switch company' }),
    ).toHaveTextContent('Your role: Admin');
    expect(within(sidebar).getByRole('link', { name: 'Settings' })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: 'Help & support' })).toBeInTheDocument();
    expect(within(sidebar).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });
});
