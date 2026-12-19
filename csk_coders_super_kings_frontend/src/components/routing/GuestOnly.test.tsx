import { screen } from '@testing-library/react';
import { session, setLastCompanySlug } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { renderRoute } from '@/test/renderRoute';

const multi = mockAccounts['multi@consultant.app']!;

describe('route guards', () => {
  it('sends a signed-in user who opens /login to their last company', async () => {
    session.signIn({ accessToken: 't', user: multi.user, memberships: multi.memberships });
    setLastCompanySlug('zenith');

    const { router } = renderRoute('/login');

    expect(
      await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)/ }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/m/zenith/overview');
    expect(screen.getAllByText('Zenith Foods').length).toBeGreaterThan(0);
  });

  it('shows a loader, not the form, while the session check runs', () => {
    renderRoute('/login'); // status is still 'checking'
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Welcome back' })).not.toBeInTheDocument();
  });

  it('sends guests from a signed-in page to /login with ?next=', async () => {
    session.clear();
    const { router } = renderRoute('/m/acme/overview');

    await screen.findByRole('heading', { name: 'Welcome back' });
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.search).toBe('?next=%2Fm%2Facme%2Foverview');
  });
});
