import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/mocks/server';
import { session } from '@/lib/session';
import { passwordStrength } from '@/lib/validation/resetPassword';
import { renderRoute } from '@/test/renderRoute';

async function open(path: string, heading: string) {
  session.clear();
  const user = userEvent.setup();
  const view = renderRoute(path);
  await screen.findByRole('heading', { name: heading });
  return { user, ...view };
}

describe('Forgot password', () => {
  it('state 1 shows the board wording and validates the email', async () => {
    const { user } = await open('/forgot-password', 'Forgot your password?');
    expect(
      screen.getByText(
        "No problem. Enter your work email and we'll send you a link to set a new one.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');

    await user.type(screen.getByLabelText('Work email'), 'nope');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText('Enter a valid work email')).toBeInTheDocument();
  });

  it('moves to "Check your email" with a disabled countdown button', async () => {
    const { user } = await open('/forgot-password', 'Forgot your password?');
    await user.type(screen.getByLabelText('Work email'), 'nobody@example.com');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));

    await screen.findByRole('heading', { name: 'Check your email' });
    expect(screen.getByText('nobody@example.com')).toBeInTheDocument();
    expect(screen.getByText(/The link works for 30 minutes\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send it again in 0:60/ })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toBeInTheDocument();
  });

  it('state 3 checks the passwords, then shows "Password changed"', async () => {
    const { user } = await open('/forgot-password?token=abc123', 'Set a new password');

    await user.type(screen.getByLabelText('New password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByText('Use at least 10 characters')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('New password'));
    await user.type(screen.getByLabelText('New password'), 'Correct-horse-42');
    expect(screen.getByText('Strong')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Confirm password'), 'Different-horse-42');
    await user.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByText("The passwords don't match")).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Confirm password'));
    await user.type(screen.getByLabelText('Confirm password'), 'Correct-horse-42');
    await user.click(screen.getByRole('button', { name: 'Save new password' }));

    await screen.findByRole('heading', { name: 'Password changed' });
    expect(screen.getByText("You've been signed out on other devices.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  });

  it('an expired token returns to state 1 with the expiry message', async () => {
    const { user, router } = await open('/forgot-password?token=expired', 'Set a new password');
    await user.type(screen.getByLabelText('New password'), 'Correct-horse-42');
    await user.type(screen.getByLabelText('Confirm password'), 'Correct-horse-42');
    await user.click(screen.getByRole('button', { name: 'Save new password' }));

    await screen.findByRole('heading', { name: 'Forgot your password?' });
    expect(screen.getByText('That link has expired. Send a new one.')).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
  });

  it('429 shows "Too many requests for this email. Try again in an hour." and keeps the form', async () => {
    server.use(
      http.post('/api/auth/forgot', () =>
        HttpResponse.json(
          { error: { code: 'RATE_LIMITED', message: 'Too many requests' } },
          { status: 429 },
        ),
      ),
    );
    const { user } = await open('/forgot-password', 'Forgot your password?');
    await user.type(screen.getByLabelText('Work email'), 'nobody@example.com');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(
      await screen.findByText('Too many requests for this email. Try again in an hour.'),
    ).toBeInTheDocument();
    // Still on step 1, with what was typed
    expect(screen.getByRole('heading', { name: 'Forgot your password?' })).toBeInTheDocument();
    expect(screen.getByLabelText('Work email')).toHaveValue('nobody@example.com');
    expect(screen.getByRole('button', { name: 'Send reset link' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});

describe('passwordStrength', () => {
  it('scores length and variety', () => {
    expect(passwordStrength('short').label).toBe('Too short');
    expect(passwordStrength('aaaaaaaaaa').label).toBe('Weak');
    expect(passwordStrength('Aaaaaaaaaa1').label).toBe('Fair');
    expect(passwordStrength('Correct-horse-42').label).toBe('Strong');
  });
});
