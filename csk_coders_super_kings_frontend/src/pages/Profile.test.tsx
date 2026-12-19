import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

const DEV = 'dev@consultant.app'; // Admin in Acme Corp and Nova Retail
const SETUP = 'setup@consultant.app'; // the only Owner of its company

/** Signs in with a token the mock API reads the email back out of. */
function signInAs(email: string) {
  const account = mockAccounts[email]!;
  session.signIn({
    accessToken: `mock-access.${btoa(email)}.1`,
    user: account.user,
    memberships: account.memberships,
  });
}

async function openProfile(email = DEV, path = '/profile') {
  const user = userEvent.setup();
  signInAs(email);
  render(<Toaster />);
  const utils = renderRoute(path);
  await screen.findByRole('heading', { level: 1, name: mockAccounts[email]!.user.name });
  return { user, ...utils };
}

const section = (name: string) => screen.getByRole('region', { name });

describe('Your profile', () => {
  it('shows the header and every section, in order', async () => {
    await openProfile();

    expect(screen.getByText('dev@consultant.app')).toBeInTheDocument();
    expect(screen.getByText('Member of 2 companies')).toBeInTheDocument();
    expect(
      screen.getByText('These settings apply in every company you belong to.'),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Photo',
      'Your details',
      'Change password',
      'Two-step sign-in',
      'Other ways to sign in',
      "Where you're signed in",
      'Your companies',
    ]);
  });

  it('shows skeletons while loading, then an error with Try again that recovers', async () => {
    let fail = true;
    server.use(
      http.get('/api/profile', () =>
        fail
          ? HttpResponse.json({ error: { code: 'SERVER_ERROR', message: 'Down' } }, { status: 500 })
          : undefined,
      ),
    );
    const user = userEvent.setup();
    signInAs(DEV);
    renderRoute('/profile');

    expect(screen.getByLabelText('Loading your profile')).toBeInTheDocument();
    // Server errors are retried once (about 1 s) before the error shows
    const message = await screen.findByText("We couldn't load your profile.", undefined, {
      timeout: 4000,
    });
    const alert = message.closest<HTMLElement>('[role="alert"]')!;

    fail = false;
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dev Kumar' })).toBeInTheDocument();
  });

  it('saves only changed details, shows a toast, and Undo puts them back', async () => {
    const sent: unknown[] = [];
    server.use(
      http.patch('/api/profile', async ({ request }) => {
        sent.push(await request.clone().json());
        return undefined;
      }),
    );
    const { user } = await openProfile();
    const details = section('Your details');

    const title = within(details).getByLabelText('Job title');
    await user.clear(title);
    await user.type(title, 'Head of IT');
    await user.type(within(details).getByLabelText('Phone'), '+91 98765 43210');
    await user.click(within(details).getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Your details are saved')).toBeInTheDocument();
    expect(sent[0]).toEqual({ jobTitle: 'Head of IT', phone: '+919876543210' });

    // sonner calls setPointerCapture on pointer down, which jsdom lacks: a plain click is enough
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sent[1]).toEqual({ jobTitle: 'IT manager', phone: null }));
    await waitFor(() =>
      expect(within(details).getByLabelText('Job title')).toHaveValue('IT manager'),
    );
  });

  it('explains a bad phone number next to the field', async () => {
    const { user } = await openProfile();
    const details = section('Your details');
    await user.type(within(details).getByLabelText('Phone'), '98765');
    await user.click(within(details).getByRole('button', { name: 'Save changes' }));
    expect(await within(details).findByText('Enter all 10 digits (5 so far)')).toBeInTheDocument();
  });

  it('the phone box stops at 10 digits for India', async () => {
    const { user } = await openProfile();
    const phone = within(section('Your details')).getByLabelText('Phone');
    await user.type(phone, '7'.repeat(24));
    expect(phone).toHaveValue('7777777777');
  });

  it('a new name shows in the top bar straight away', async () => {
    const { user } = await openProfile();
    const name = within(section('Your details')).getByLabelText('Full name');
    await user.clear(name);
    await user.type(name, 'Dev K');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(session.get().user?.name).toBe('Dev K'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dev K' })).toBeInTheDocument();
  });

  it('initials: suggested, colours by keyboard, live preview, Reset to suggested, save', async () => {
    const { user } = await openProfile();
    await user.click(within(section('Photo')).getByRole('button', { name: 'Use initials' }));
    const dialog = await screen.findByRole('dialog', { name: 'Use initials' });

    const input = within(dialog).getByLabelText('Initials');
    expect(input).toHaveValue('DK');
    await user.clear(input);
    await user.type(input, 'q1z');
    expect(input).toHaveValue('QZ');

    const colours = within(dialog).getByRole('radiogroup', { name: 'Colour' });
    const checked = () => within(colours).getByRole('radio', { checked: true });
    const before = checked().getAttribute('aria-label');
    checked().focus();
    await user.keyboard('{ArrowRight}');
    expect(checked().getAttribute('aria-label')).not.toBe(before);
    expect(checked()).toHaveFocus();
    await user.keyboard('{End}');
    expect(checked()).toHaveAccessibleName('Slate');

    await user.click(within(dialog).getByRole('button', { name: 'Reset to suggested' }));
    expect(input).toHaveValue('DK');

    await user.clear(input);
    await user.type(input, 'DVK');
    await user.click(within(dialog).getByRole('button', { name: 'Use these initials' }));
    expect(await screen.findByText('Initials saved')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(session.get().user?.avatar).toMatchObject({ kind: 'INITIALS', initials: 'DVK' });
  });

  it('change password: wrong current password is shown on the field', async () => {
    const { user } = await openProfile();
    const pw = section('Change password');
    await user.type(within(pw).getByLabelText('Current password'), 'wrong');
    await user.type(within(pw).getByLabelText('New password'), 'Sunrise2026!');
    await user.type(within(pw).getByLabelText('Confirm new password'), 'Sunrise2026!');
    expect(within(pw).getByText('Strong')).toBeInTheDocument();
    await user.click(within(pw).getByRole('button', { name: 'Update password' }));
    expect(await within(pw).findByText("That password isn't right")).toBeInTheDocument();
  });

  it('change password: success signs out the other devices', async () => {
    const { user } = await openProfile();
    const pw = section('Change password');
    await user.type(within(pw).getByLabelText('Current password'), 'old-password1');
    await user.type(within(pw).getByLabelText('New password'), 'Sunrise2026!');
    await user.type(within(pw).getByLabelText('Confirm new password'), 'Sunrise2026!');
    await user.click(within(pw).getByRole('button', { name: 'Update password' }));
    expect(
      await screen.findByText('Password updated. We signed you out on 2 other devices.'),
    ).toBeInTheDocument();
    expect(within(pw).getByLabelText('New password')).toHaveValue('');
  });

  it('two-step sign-in: set up with the QR code, then backup codes', async () => {
    const { user } = await openProfile();
    const twoStep = section('Two-step sign-in');
    await user.click(within(twoStep).getByRole('switch', { name: 'Two-step sign-in' }));
    const dialog = await screen.findByRole('dialog', { name: 'Set up two-step sign-in' });
    expect(
      await within(dialog).findByAltText('QR code to add SpendWise to your authenticator app'),
    ).toBeInTheDocument();

    const code = within(dialog).getByLabelText('6-digit code');
    await user.type(code, '000000');
    await user.click(within(dialog).getByRole('button', { name: 'Turn on' }));
    expect(await within(dialog).findByText(/That code didn't work/)).toBeInTheDocument();

    await user.clear(code);
    await user.type(code, '482913');
    await user.click(within(dialog).getByRole('button', { name: 'Turn on' }));
    const codes = await screen.findByRole('list', { name: 'Backup codes' });
    expect(within(codes).getAllByRole('listitem')).toHaveLength(10);

    await user.click(screen.getByRole('button', { name: "I've saved these codes" }));
    expect(within(twoStep).getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    expect(within(twoStep).getByRole('button', { name: 'Get new codes' })).toBeInTheDocument();
  });

  it('other ways to sign in: disconnect Google, connect Microsoft', async () => {
    const { user } = await openProfile();
    const methods = section('Other ways to sign in');
    expect(
      within(methods).getByText(/Connected as dev@consultant.app · since 14 Sept? 2026/),
    ).toBeInTheDocument();

    await user.click(within(methods).getByRole('button', { name: 'Disconnect Google' }));
    const dialog = await screen.findByRole('dialog', { name: 'Disconnect Google?' });
    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByText('Google disconnected')).toBeInTheDocument();
    expect(within(methods).getByRole('button', { name: 'Connect Google' })).toBeInTheDocument();

    // The mock links at once and "returns" to /settings/profile?linked=microsoft
    await user.click(within(methods).getByRole('button', { name: 'Connect Microsoft' }));
    expect(
      await screen.findByText('Microsoft connected. You can now sign in with it.'),
    ).toBeInTheDocument();
  });

  it('shows a plain message when the Google/Microsoft round trip fails', async () => {
    await openProfile(DEV, '/settings/profile?error=identity_in_use');
    expect(
      await screen.findByText('That account is already connected to another SpendWise user.'),
    ).toBeInTheDocument();
  });

  it("where you're signed in: sign out one device, then all the others", async () => {
    const { user } = await openProfile();
    const devices = section("Where you're signed in");
    // Table rows and cards both exist in jsdom (CSS decides which shows); use the table
    const table = await within(devices).findByRole('table');
    expect(within(table).getByText('This device')).toBeInTheDocument();
    expect(within(table).getByText('Mumbai')).toBeInTheDocument();
    expect(
      within(table).getByRole('button', { name: 'Sign out of this device' }),
    ).toBeInTheDocument();

    await user.click(
      within(table).getByRole('button', { name: 'Sign out Safari on iOS in Mumbai' }),
    );
    expect(await screen.findByText('Signed out of Safari on iOS')).toBeInTheDocument();
    await waitFor(() => expect(within(table).queryByText('Mumbai')).not.toBeInTheDocument());

    await user.click(
      within(devices).getByRole('button', { name: 'Sign out of all other devices' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Sign out of all other devices?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sign out of all other devices' }));
    expect(await screen.findByText('Signed out of 1 other device')).toBeInTheDocument();
    expect(
      await within(devices).findByText(
        "You're signed in on this device only. Nothing else to sign out.",
      ),
    ).toBeInTheDocument();
  });

  it('your companies: leave one, and it leaves the company switcher too', async () => {
    const { user } = await openProfile();
    const companies = section('Your companies');
    expect(within(companies).getAllByText('Admin')).toHaveLength(2);

    await user.click(within(companies).getByRole('button', { name: 'Leave Nova Retail' }));
    const dialog = await screen.findByRole('dialog', { name: 'Leave Nova Retail?' });
    await user.click(within(dialog).getByRole('button', { name: 'Leave company' }));

    expect(await screen.findByText('You left Nova Retail')).toBeInTheDocument();
    expect(within(companies).queryByText('Nova Retail')).not.toBeInTheDocument();
    expect(screen.getByText('Member of 1 company')).toBeInTheDocument();
    expect(session.get().memberships.map((m) => m.slug)).toEqual(['acme']);
  });

  it('the only Owner is told why they cannot leave, and gets no Leave button', async () => {
    await openProfile(SETUP);
    const companies = section('Your companies');
    expect(
      within(companies).getByText(
        "You're the only owner. Make someone else an owner before you leave.",
      ),
    ).toBeInTheDocument();
    expect(within(companies).queryByRole('button', { name: /^Leave/ })).not.toBeInTheDocument();
  });
});
