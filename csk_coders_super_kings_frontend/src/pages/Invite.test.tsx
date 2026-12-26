import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import { authEvents } from '@/api/api';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import {
  MOCK_INVITE_TOKENS,
  MOCK_INVITED_EXISTING_EMAIL,
  MOCK_INVITED_NEW_EMAIL,
} from '@/mocks/inviteAcceptData';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

const T = MOCK_INVITE_TOKENS;

function signInAs(email: string) {
  const account = mockAccounts[email]!;
  session.signIn({
    accessToken: `mock-access.${btoa(email)}.1`,
    user: account.user,
    memberships: account.memberships,
  });
}

function open(token: string) {
  render(<Toaster />);
  return renderRoute(`/invite/${token}`);
}

const fail = (status: number, code: string, message: string, fields?: Record<string, string>) =>
  HttpResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status });

const acceptReturns = (response: () => Response) =>
  server.use(http.post('/api/invites/:token/accept', response));

describe('Invite page', () => {
  describe('signed out, no account yet', () => {
    beforeEach(() => session.clear());

    it("shows the board's words, initials, SSO and the name + password form", async () => {
      open(T.newUser);
      expect(
        await screen.findByRole('heading', {
          name: 'Dev Kumar invited you to join Acme Corp on SpendWise as Finance',
        }),
      ).toBeInTheDocument();
      expect(screen.getByText('You approve savings and see all spend')).toBeInTheDocument();
      expect(screen.getByTestId('company-initials')).toHaveTextContent('AC');
      expect(screen.getByLabelText('Email')).toHaveValue(MOCK_INVITED_NEW_EMAIL);
      expect(screen.getByLabelText('Full name')).toBeInTheDocument();
      expect(screen.getByLabelText('Password')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Sign up with Google' })).toHaveAttribute(
        'href',
        '/api/auth/oauth/google/signin?next=%2Finvite%2Fnew-user-valid-000001',
      );
      expect(screen.getByRole('link', { name: 'Sign up with Microsoft' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Join Acme Corp' })).toBeInTheDocument();
      expect(screen.getByText('Not you? You can ignore this email.')).toBeInTheDocument();
    });

    it('shows skeletons while the invite loads', async () => {
      open(T.newUser);
      expect(screen.getByTestId('invite-skeleton')).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Loading your invitation');
      await screen.findByRole('button', { name: 'Join Acme Corp' });
    });

    it('checks the fields: name, 8+ characters, a number', async () => {
      const user = userEvent.setup();
      open(T.newUser);
      await user.click(await screen.findByRole('button', { name: 'Join Acme Corp' }));
      expect(await screen.findByText('Enter your full name')).toBeInTheDocument();
      expect(screen.getByText('Choose a password')).toBeInTheDocument();

      await user.type(screen.getByLabelText('Password'), 'abc1');
      await user.click(screen.getByRole('button', { name: 'Join Acme Corp' }));
      expect(await screen.findByText('Use at least 8 characters')).toBeInTheDocument();

      await user.clear(screen.getByLabelText('Password'));
      await user.type(screen.getByLabelText('Password'), 'longpassword');
      await user.click(screen.getByRole('button', { name: 'Join Acme Corp' }));
      expect(await screen.findByText('Include at least one number')).toBeInTheDocument();
    });

    it('shows the strength meter as the password is typed', async () => {
      const user = userEvent.setup();
      open(T.newUser);
      await user.type(await screen.findByLabelText('Password'), 'abc');
      expect(screen.getByText(/Strength:/)).toHaveTextContent('Weak');
      await user.type(screen.getByLabelText('Password'), 'defgh12');
      expect(screen.getByText(/Strength:/)).toHaveTextContent('Okay');
    });

    it('creates the account, signs in, and lands on Overview with a welcome toast', async () => {
      const user = userEvent.setup();
      const { router } = open(T.newUser);
      await user.type(await screen.findByLabelText('Full name'), 'Aarav Mehta');
      await user.type(screen.getByLabelText('Password'), 'Spendwise2026');
      await user.click(screen.getByRole('button', { name: 'Join Acme Corp' }));

      expect(await screen.findByText('Welcome to Acme Corp')).toBeInTheDocument();
      await waitFor(() => expect(router.state.location.pathname).toBe('/m/acme/overview'));
      expect(session.get().status).toBe('signedIn');
      expect(session.get().user?.email).toBe(MOCK_INVITED_NEW_EMAIL);
      expect(session.get().memberships).toEqual([
        expect.objectContaining({ companyId: 'c_acme', slug: 'acme', role: 'FINANCE' }),
      ]);
    });

    it("puts the server's field messages under the field", async () => {
      const user = userEvent.setup();
      acceptReturns(() =>
        fail(400, 'VALIDATION_ERROR', 'Validation failed', {
          password: 'Password must not be your email',
        }),
      );
      open(T.newUser);
      await user.type(await screen.findByLabelText('Full name'), 'Aarav Mehta');
      await user.type(screen.getByLabelText('Password'), 'Spendwise2026');
      await user.click(screen.getByRole('button', { name: 'Join Acme Corp' }));
      expect(await screen.findByText('Password must not be your email')).toBeInTheDocument();
      expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
    });

    it('a paused company shows the reason inline and keeps the form', async () => {
      const user = userEvent.setup();
      open(T.paused);
      await user.type(await screen.findByLabelText('Full name'), 'Aarav Mehta');
      await user.type(screen.getByLabelText('Password'), 'Spendwise2026');
      await user.click(screen.getByRole('button', { name: 'Join Acme Corp' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('This company is paused');
      expect(screen.getByRole('button', { name: 'Join Acme Corp' })).toBeEnabled();
    });

    it('SIGN_IN_REQUIRED switches to "Sign in to accept" without signing anyone out', async () => {
      const user = userEvent.setup();
      const onExpired = vi.spyOn(authEvents, 'onSessionExpired').mockImplementation(() => {});
      acceptReturns(() => fail(401, 'SIGN_IN_REQUIRED', 'Sign in to accept this invitation'));
      open(T.newUser);
      await user.type(await screen.findByLabelText('Full name'), 'Aarav Mehta');
      await user.type(screen.getByLabelText('Password'), 'Spendwise2026');
      await user.click(screen.getByRole('button', { name: 'Join Acme Corp' }));
      expect(await screen.findByRole('link', { name: 'Sign in to accept' })).toHaveAttribute(
        'href',
        '/login?next=%2Finvite%2Fnew-user-valid-000001',
      );
      expect(onExpired).not.toHaveBeenCalled();
      onExpired.mockRestore();
    });
  });

  describe('signed out, account exists', () => {
    beforeEach(() => session.clear());

    it('offers "Sign in to accept", which comes back to this link', async () => {
      open(T.existingUser);
      expect(
        await screen.findByRole('heading', {
          name: 'Dev Kumar invited you to join Nova Retail on SpendWise as Procurement',
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByText('You give final approval and update the contract'),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Sign in to accept' })).toHaveAttribute(
        'href',
        '/login?next=%2Finvite%2Fexisting-user-valid-01',
      );
      expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
      expect(screen.getByText('Not you? You can ignore this email.')).toBeInTheDocument();
    });
  });

  describe('signed in', () => {
    it('as the invited email: one Join button, then Overview with the toast', async () => {
      const user = userEvent.setup();
      signInAs(MOCK_INVITED_EXISTING_EMAIL);
      const { router } = open(T.existingUser);
      expect(await screen.findByText(MOCK_INVITED_EXISTING_EMAIL)).toBeInTheDocument();
      expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Join Nova Retail' }));

      expect(await screen.findByText('Welcome to Nova Retail')).toBeInTheDocument();
      await waitFor(() => expect(router.state.location.pathname).toBe('/m/nova/overview'));
      expect(session.get().memberships).toContainEqual(
        expect.objectContaining({ companyId: 'c_nova', slug: 'nova', role: 'PROCUREMENT' }),
      );
    });

    it('as someone else: says who the invite is for, and Sign out leads to the right form', async () => {
      const user = userEvent.setup();
      signInAs('dev@consultant.app');
      open(T.existingUser);
      expect(
        await screen.findByRole('heading', {
          name: `This invite is for ${MOCK_INVITED_EXISTING_EMAIL}.`,
        }),
      ).toBeInTheDocument();
      expect(screen.getByText('Sign out and use that account.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Join Nova Retail' })).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Sign out' }));
      expect(await screen.findByRole('link', { name: 'Sign in to accept' })).toBeInTheDocument();
      expect(session.get().status).toBe('signedOut');
    });

    it('403 INVITE_WRONG_ACCOUNT from the server shows the same message', async () => {
      const user = userEvent.setup();
      acceptReturns(() =>
        fail(
          403,
          'INVITE_WRONG_ACCOUNT',
          `This invite is for ${MOCK_INVITED_EXISTING_EMAIL}. Sign out and use that account.`,
        ),
      );
      signInAs(MOCK_INVITED_EXISTING_EMAIL);
      open(T.existingUser);
      await user.click(await screen.findByRole('button', { name: 'Join Nova Retail' }));
      expect(
        await screen.findByRole('heading', {
          name: `This invite is for ${MOCK_INVITED_EXISTING_EMAIL}.`,
        }),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    });
  });

  describe('invites that cannot be used', () => {
    beforeEach(() => session.clear());

    it.each([
      ['expired', T.expired],
      ['revoked', T.revoked],
    ])('%s: asks the inviter for a new one', async (_label, token) => {
      open(token);
      expect(
        await screen.findByRole('heading', { name: 'This invitation has expired.' }),
      ).toBeInTheDocument();
      expect(screen.getByText('Ask Dev Kumar to send a new one.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Join/ })).not.toBeInTheDocument();
    });

    it('INVITE_EXPIRED on accept shows the expired card', async () => {
      const user = userEvent.setup();
      acceptReturns(() => fail(422, 'INVITE_EXPIRED', 'This invitation has expired'));
      signInAs(MOCK_INVITED_EXISTING_EMAIL);
      open(T.existingUser);
      await user.click(await screen.findByRole('button', { name: 'Join Nova Retail' }));
      expect(
        await screen.findByRole('heading', { name: 'This invitation has expired.' }),
      ).toBeInTheDocument();
      expect(screen.getByText('Ask Dev Kumar to send a new one.')).toBeInTheDocument();
    });

    it('already accepted: says so, with Sign in', async () => {
      open(T.accepted);
      expect(
        await screen.findByRole('heading', { name: 'This invitation was already used.' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    });

    it('INVITE_USED on accept shows the same card', async () => {
      const user = userEvent.setup();
      acceptReturns(() => fail(422, 'INVITE_USED', 'This invitation has already been used'));
      signInAs(MOCK_INVITED_EXISTING_EMAIL);
      open(T.existingUser);
      await user.click(await screen.findByRole('button', { name: 'Join Nova Retail' }));
      expect(
        await screen.findByRole('heading', { name: 'This invitation was already used.' }),
      ).toBeInTheDocument();
    });

    it.each([
      ['an unknown token (404)', 'unknown-token-00000001'],
      ['a malformed token (400)', 'abc'],
    ])("%s: This link doesn't work", async (_label, token) => {
      open(token);
      expect(
        await screen.findByRole('heading', { name: "This link doesn't work" }),
      ).toBeInTheDocument();
    });

    it('429: Too many tries, wait a minute', async () => {
      open(T.rateLimited);
      expect(
        await screen.findByRole('heading', { name: 'Too many tries, wait a minute' }),
      ).toBeInTheDocument();
    });

    it('a server error shows Try again, which reloads the invite', { timeout: 15000 }, async () => {
      const user = userEvent.setup();
      let calls = 0;
      server.use(
        http.get('/api/invites/:token', () => {
          calls += 1;
          return calls <= 2 ? fail(500, 'SERVER_ERROR', 'Something went wrong') : undefined;
        }),
      );
      open(T.newUser);
      // The query client retries a server error once (about a second) before showing it
      const alert = await screen.findByRole('alert', {}, { timeout: 4000 });
      expect(alert).toHaveTextContent("We couldn't load this invitation.");
      await user.click(within(alert).getByRole('button', { name: 'Try again' }));
      expect(await screen.findByRole('button', { name: 'Join Acme Corp' })).toBeInTheDocument();
    });
  });

  describe('phone layout', () => {
    const original = { width: window.innerWidth, matchMedia: window.matchMedia };
    beforeEach(() => {
      session.clear();
      window.innerWidth = 360;
      window.matchMedia = ((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      })) as unknown as typeof window.matchMedia;
    });
    afterEach(() => {
      window.innerWidth = original.width;
      window.matchMedia = original.matchMedia;
    });

    it('at 360px the card fills the width and the buttons are full width and tall enough', async () => {
      open(T.newUser);
      const join = await screen.findByRole('button', { name: 'Join Acme Corp' });
      expect(join).toHaveClass('w-full', 'h-11');
      const main = screen.getByRole('main');
      expect(main).toHaveClass('px-4');
      expect(main.firstElementChild).toHaveClass('w-full');
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
    });
  });
});
