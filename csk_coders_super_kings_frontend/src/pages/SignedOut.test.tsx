import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { IdleTimeoutDialog } from '@/components/common/IdleTimeoutDialog';
import { session } from '@/lib/session';
import { renderRoute } from '@/test/renderRoute';

describe('Signed out page', () => {
  beforeEach(() => {
    session.signIn({
      accessToken: 't',
      user: { id: 'u', name: 'N', email: 'n@x.io' },
      memberships: [],
    });
    session.setCompany('c_acme');
  });

  it('manual: board wording, and clears token and company on arrival', async () => {
    renderRoute('/signed-out?reason=manual');
    expect(await screen.findByRole('heading', { name: "You've signed out" })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in again' })).toHaveAttribute('href', '/login');
    expect(
      screen.getByRole('link', { name: 'Sign in with a different account' }),
    ).toBeInTheDocument();
    expect(session.getAccessToken()).toBeNull();
    expect(session.getCompanyId()).toBeNull();
  });

  it('all: signed out on all devices', async () => {
    renderRoute('/signed-out?reason=all');
    expect(
      await screen.findByRole('heading', { name: 'Signed out on all devices' }),
    ).toBeInTheDocument();
  });

  it('expired: keeps ?next= on the sign-in link and ignores unsafe ones', async () => {
    const first = renderRoute('/signed-out?reason=expired&next=%2Fm%2Facme%2Foverview');
    expect(await screen.findByRole('link', { name: 'Sign in and continue' })).toHaveAttribute(
      'href',
      '/login?next=%2Fm%2Facme%2Foverview',
    );
    first.unmount();

    renderRoute('/signed-out?reason=expired&next=https%3A%2F%2Fevil.test');
    expect(await screen.findByRole('link', { name: 'Sign in and continue' })).toHaveAttribute(
      'href',
      '/login',
    );
  });
});

describe('Idle timeout dialog', () => {
  afterEach(() => vi.useRealTimers());

  it('warns, counts down, and signs out to ?reason=expired', async () => {
    vi.useFakeTimers();
    const router = createMemoryRouter(
      [
        {
          path: '/m/acme/overview',
          element: <IdleTimeoutDialog warningMs={2000} limitMs={5000} />,
        },
        { path: '/signed-out', element: <p>gone</p> },
      ],
      { initialEntries: ['/m/acme/overview'] },
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Still there?');
    expect(screen.getByRole('alertdialog')).toHaveTextContent('0:0');
    expect(screen.getByRole('button', { name: 'Stay signed in' })).toHaveFocus();

    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(router.state.location.pathname).toBe('/signed-out');
    expect(router.state.location.search).toContain('reason=expired');
    expect(router.state.location.search).toContain('next=%2Fm%2Facme%2Foverview');
  });

  it.each([
    ['manual', 'signed-out'],
    ['expired', 'expired'],
    ['all', 'everywhere'],
  ])('%s (%s): links to the website in the same tab, under the sign-in button', async (reason) => {
    renderRoute(`/signed-out?reason=${reason}`);
    const link = await screen.findByRole('link', { name: 'Go to the SpendWise website' });
    expect(link).toHaveAttribute('href', 'https://spendwise.ai');
    expect(link).not.toHaveAttribute('target');
    const signIn = screen.getByRole('link', { name: /^Sign in (again|and continue)$/ });
    expect(signIn.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
