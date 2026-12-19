import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { session } from '@/lib/session';
import { renderRoute } from '@/test/renderRoute';

async function openSignIn(path = '/login') {
  session.clear(); // signed out, session check finished
  const user = userEvent.setup();
  const view = renderRoute(path);
  await screen.findByRole('heading', { name: 'Welcome back' });
  return { user, ...view };
}

const emailField = () => screen.getByLabelText('Email address');
const passwordField = () => screen.getByLabelText('Password');

describe('Sign in page', () => {
  it('shows every part of the design board', async () => {
    await openSignIn();
    expect(screen.getByText('Every software subscription. One clear view.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /continue with google/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /continue with microsoft/i })).toBeInTheDocument();
    expect(screen.getByText('or with email')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
    expect(
      screen.getByRole('checkbox', { name: 'Keep me signed in on this device' }),
    ).toBeChecked();
    expect(screen.getByRole('link', { name: 'Add your company for free' })).toHaveAttribute(
      'href',
      '/signup',
    );
  });

  it('validates the fields with zod', async () => {
    const { user } = await openSignIn();
    await user.type(emailField(), 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(emailField()).toHaveAttribute('aria-invalid', 'true');
  });

  it('submits on Enter and lands one-company users on their overview', async () => {
    const { user, router } = await openSignIn();
    await user.type(emailField(), 'solo@consultant.app');
    await user.type(passwordField(), 'correct-horse{Enter}');

    expect(
      await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)/ }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/m/acme/overview');
  });

  it('sends multi-company users to /companies and honours ?next=', async () => {
    const first = await openSignIn();
    await first.user.type(emailField(), 'multi@consultant.app');
    await first.user.type(passwordField(), 'pw{Enter}');
    await screen.findByRole('heading', { name: 'Welcome back, Meera' });
    first.unmount();

    const second = await openSignIn('/login?next=%2Fm%2Fzenith%2Foverview');
    await second.user.type(emailField(), 'multi@consultant.app');
    await second.user.type(passwordField(), 'pw{Enter}');
    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)/ });
    expect(second.router.state.location.pathname).toBe('/m/zenith/overview');
  });

  it('sends 2FA users to /verify with the challenge id', async () => {
    const { user, router } = await openSignIn();
    await user.type(emailField(), '2fa@consultant.app');
    await user.type(passwordField(), 'pw{Enter}');

    await screen.findByRole('heading', { name: 'Quick security check' });
    expect(screen.getByText('2fa@consultant.app')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/verify');
    expect(router.state.location.search).toBe('?c=ch_u_2fa');
  });

  it('on a wrong password keeps the email, clears and focuses the password, and announces it', async () => {
    const { user } = await openSignIn();
    await user.type(emailField(), 'dev@consultant.app');
    await user.type(passwordField(), 'wrong{Enter}');

    const alert = await screen.findByRole('alert');
    expect(
      await within(alert).findByText(/That email and password don't match\. Try again or/),
    ).toBeInTheDocument();
    expect(within(alert).getByRole('link', { name: 'reset your password' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
    expect(emailField()).toHaveValue('dev@consultant.app');
    expect(passwordField()).toHaveValue('');
    expect(passwordField()).toHaveFocus();
  });

  it('shows the lockout message after 5 failures', async () => {
    const { user } = await openSignIn();
    await user.type(emailField(), 'dev@consultant.app');
    for (let i = 0; i < 5; i += 1) {
      await user.type(passwordField(), 'wrong{Enter}');
      await within(screen.getByRole('alert')).findByText(/Try again|Too many tries/);
    }
    expect(
      within(screen.getByRole('alert')).getByText(/Too many tries\. Wait 15 minutes or/),
    ).toBeInTheDocument();
  });

  it('Show / Hide reveals the password without submitting', async () => {
    const { user } = await openSignIn();
    await user.type(passwordField(), 'secret');
    expect(passwordField()).toHaveAttribute('type', 'password');

    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(passwordField()).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByText('Enter a valid email address')).not.toBeInTheDocument();
  });
});
