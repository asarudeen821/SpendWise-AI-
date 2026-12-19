import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { session } from '@/lib/session';
import { MOCK_2FA_CODE, MOCK_BACKUP_CODE } from '@/mocks/data';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

const box = (n: number) => screen.getByRole('textbox', { name: `Digit ${n} of 6` });

/** Sign in as the 2FA account so a real challenge exists, and land on /verify. */
async function reachVerify(startPath = '/login') {
  session.clear();
  const user = userEvent.setup();
  const view = renderRoute(startPath);
  await screen.findByRole('heading', { name: 'Welcome back' });
  await user.type(screen.getByLabelText('Email address'), '2fa@consultant.app');
  await user.type(screen.getByLabelText('Password'), 'pw{Enter}');
  await screen.findByRole('heading', { name: 'Quick security check' });
  return { user, ...view };
}

describe('2-step check', () => {
  it('shows the board wording, with the email from Sign in', async () => {
    await reachVerify();
    expect(screen.getByText('2fa@consultant.app')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '6-digit code' })).toBeInTheDocument();
    expect(
      screen.getByText(
        "The code changes every 30 seconds. We'll continue as soon as all 6 digits are in.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: "Don't ask again on this computer for 30 days" }),
    ).toBeChecked();
    expect(screen.getByRole('button', { name: 'Verify and continue' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Lost your phone? Use a backup code' }),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
  });

  it('submits by itself on the 6th digit, once, and lands on the overview', async () => {
    const { user, router } = await reachVerify();
    let verifyCalls = 0;
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('/api/auth/2fa/verify')) verifyCalls += 1;
    });

    await user.click(box(1));
    await user.keyboard(MOCK_2FA_CODE);

    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)/ });
    expect(router.state.location.pathname).toBe('/m/acme/overview');
    expect(verifyCalls).toBe(1);
    server.events.removeAllListeners();
  });

  it('works with a pasted code, and honours ?next= from Sign in', async () => {
    const { user, router } = await reachVerify('/login?next=%2Fcompanies');
    await user.click(box(3));
    await user.paste('482 913');

    await screen.findByRole('heading', { name: 'Welcome back, Tara' });
    expect(router.state.location.pathname).toBe('/companies');
  });

  it('wrong code: clears the boxes, marks them invalid, focuses the first and announces it', async () => {
    const { user } = await reachVerify();
    await user.click(box(1));
    await user.keyboard('111111');

    expect(
      await within(screen.getByRole('alert')).findByText(
        "That code didn't work. Codes change every 30 seconds.",
      ),
    ).toBeInTheDocument();
    for (let n = 1; n <= 6; n += 1) {
      expect(box(n)).toHaveValue('');
      expect(box(n)).toHaveAttribute('aria-invalid', 'true');
    }
    expect(box(1)).toHaveFocus();

    // Typing again clears the red state
    await user.keyboard('4');
    expect(box(1)).not.toHaveAttribute('aria-invalid');
  });

  it('asks for all 6 digits when Verify is pressed early', async () => {
    const { user } = await reachVerify();
    await user.click(box(1));
    await user.keyboard('48{Enter}');
    expect(await screen.findByText('Enter all 6 digits')).toBeInTheDocument();
  });

  it('switches to a backup code and back', async () => {
    const { user, router } = await reachVerify();
    await user.click(screen.getByRole('button', { name: 'Lost your phone? Use a backup code' }));

    const field = screen.getByLabelText('Backup code');
    expect(field).toHaveFocus();
    expect(screen.queryByRole('group', { name: '6-digit code' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Use the authenticator app instead' }));
    expect(box(1)).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Lost your phone? Use a backup code' }));
    await user.type(screen.getByLabelText('Backup code'), 'WRONG-0000{Enter}');
    expect(
      await screen.findByText("That backup code didn't work. Check it and try again."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Backup code')).toHaveValue('');

    await user.type(screen.getByLabelText('Backup code'), `${MOCK_BACKUP_CODE.toLowerCase()}`);
    await user.click(screen.getByRole('button', { name: 'Verify and continue' }));
    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)/ });
    expect(router.state.location.pathname).toBe('/m/acme/overview');
  });

  it('expired challenge goes back to /login with the notice', async () => {
    session.clear();
    const user = userEvent.setup();
    const { router } = renderRoute('/verify?c=ch_gone');
    await screen.findByRole('heading', { name: 'Quick security check' });
    expect(screen.getByText(/type the 6-digit code for your account/)).toBeInTheDocument();

    await user.click(box(1));
    await user.paste(MOCK_2FA_CODE);

    expect(
      await screen.findByText('Your sign-in took too long. Please start again.'),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('without ?c= goes straight to /login', async () => {
    session.clear();
    const { router } = renderRoute('/verify');
    await screen.findByRole('heading', { name: 'Welcome back' });
    expect(router.state.location.pathname).toBe('/login');
  });

  it('"Don\'t ask again" skips the check at the next sign-in', async () => {
    const first = await reachVerify();
    await first.user.click(box(1));
    await first.user.keyboard(MOCK_2FA_CODE);
    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)/ });
    first.unmount();

    session.clear();
    const user = userEvent.setup();
    const { router } = renderRoute('/login');
    await screen.findByRole('heading', { name: 'Welcome back' });
    await user.type(screen.getByLabelText('Email address'), '2fa@consultant.app');
    await user.type(screen.getByLabelText('Password'), 'pw{Enter}');
    await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)/ });
    expect(router.state.location.pathname).toBe('/m/acme/overview');
  });
});
