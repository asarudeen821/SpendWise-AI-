import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { session } from '@/lib/session';
import { MOCK_EMAIL_CODE } from '@/mocks/data';
import { renderRoute } from '@/test/renderRoute';

async function openSignUp() {
  session.clear();
  const user = userEvent.setup();
  const view = renderRoute('/signup');
  await screen.findByRole('heading', { name: 'Create your account' });
  return { user, ...view };
}

const continueButton = () => screen.getByRole('button', { name: 'Continue' });
const box = (n: number) => screen.getByRole('textbox', { name: `Digit ${n} of 6` });

/** Fill step 1 and go to step 2. */
async function fillAccount(user: ReturnType<typeof userEvent.setup>, email = 'rekha@acme.in') {
  await user.type(screen.getByLabelText('Your full name'), 'Rekha Arora');
  await user.type(screen.getByLabelText('Email address'), email);
  await user.click(continueButton());
  await screen.findByRole('heading', { name: 'Add your company' });
}

async function fillCompany(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Company name'), 'Rekha Traders');
  await user.type(passwordField(), 'blue-tiger-42');
  await user.click(screen.getByRole('checkbox', { name: /I agree to the/ }));
}

const passwordField = () => screen.getByLabelText('Create a password');
const setUpButton = () => screen.getByRole('button', { name: 'Set up my company' });

describe('Sign up', () => {
  it('shows step 1 as on the design board', async () => {
    await openSignUp();
    expect(screen.getByText('Step 1 of 2')).toBeInTheDocument();
    expect(
      screen.getByText('Find your first software savings in about 10 minutes.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Upload a spreadsheet, or try sample data.')).toBeInTheDocument();
    expect(screen.getByText('Free during your pilot · No card needed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign up with Google' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign up with Microsoft' })).toBeInTheDocument();
    expect(screen.getByText('or use your email')).toBeInTheDocument();
    expect(screen.getByLabelText('Your full name')).toHaveAttribute('placeholder', 'Retcha Arora');
    expect(
      screen.getByText('Company or personal emails (including Gmail) are both supported.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  });

  it('checks step 1 with zod and focuses the first wrong field', async () => {
    const { user } = await openSignUp();
    await user.click(continueButton());
    expect(await screen.findByText('Enter your full name')).toBeInTheDocument();
    expect(screen.getByText('Enter your email address')).toBeInTheDocument();
    expect(screen.getByLabelText('Your full name')).toHaveFocus();
    expect(screen.queryByText('Step 2 of 2')).not.toBeInTheDocument();

    // The message goes away as the field is corrected
    await user.type(screen.getByLabelText('Your full name'), 'Rekha Arora');
    expect(screen.queryByText('Enter your full name')).not.toBeInTheDocument();
  });

  it('warns about a personal email, but still lets you continue', async () => {
    const { user } = await openSignUp();
    await user.type(screen.getByLabelText('Your full name'), 'Rekha Arora');
    await user.type(screen.getByLabelText('Email address'), 'rekha@gmail.com');
    expect(
      screen.getByText('Personal emails like Gmail are supported. You can invite teammates later.'),
    ).toBeInTheDocument();
    await user.click(continueButton());
    expect(await screen.findByText('Step 2 of 2')).toBeInTheDocument();
  });

  it('shows step 2 as on the design board, with a live company link', async () => {
    const { user } = await openSignUp();
    await fillAccount(user);
    expect(screen.getByRole('heading', { name: 'Add your company' })).toHaveFocus();
    expect(screen.getByLabelText('Company name')).toHaveAttribute('placeholder', 'Acme Corp');
    expect(
      screen.getByText(/This becomes your company in SpendWise\. Your link will be/),
    ).toHaveTextContent('spendwise.app/m/acme');
    expect(passwordField()).toHaveAttribute('placeholder', 'At least 10 characters');
    expect(passwordField()).toHaveAttribute('autocomplete', 'new-password');
    expect(
      screen.getByRole('checkbox', { name: /^I agree to the Terms.* and Privacy Policy/ }),
    ).not.toBeChecked();
    expect(screen.getByRole('link', { name: /Terms/ })).toHaveAttribute('target', '_blank');
    expect(setUpButton()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Company size')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Country')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Company name'), 'Rekha Traders');
    expect(screen.getByText(/Your link will be/)).toHaveTextContent(
      'spendwise.app/m/rekha-traders',
    );
  });

  it('the strength meter follows the password rules', async () => {
    const { user } = await openSignUp();
    await fillAccount(user);
    await user.type(passwordField(), 'abc');
    expect(screen.getByText(/Strength:/)).toHaveTextContent(
      'Strength: Weak · use 10+ characters, add a number',
    );
    await user.type(passwordField(), 'defghij1');
    expect(screen.getByText(/Strength:/)).toHaveTextContent('Strength: Okay');
    await user.type(passwordField(), '-River!');
    expect(screen.getByText(/Strength:/)).toHaveTextContent('Strength: Strong');
  });

  it('keeps every value, including the password, when going Back and forward again', async () => {
    const { user } = await openSignUp();
    await fillAccount(user);
    await user.type(screen.getByLabelText('Company name'), 'Rekha Traders');
    await user.type(passwordField(), 'blue-tiger-42');

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Step 1 of 2')).toBeInTheDocument();
    expect(screen.getByLabelText('Your full name')).toHaveValue('Rekha Arora');
    expect(screen.getByLabelText('Email address')).toHaveValue('rekha@acme.in');

    await user.click(continueButton());
    await screen.findByText('Step 2 of 2');
    expect(screen.getByLabelText('Company name')).toHaveValue('Rekha Traders');
    expect(passwordField()).toHaveValue('blue-tiger-42');
  });

  it('checks step 2 with zod: company, password rules and terms', async () => {
    const { user } = await openSignUp();
    await fillAccount(user);
    await user.click(setUpButton());
    expect(await screen.findByText('Enter your company name')).toBeInTheDocument();
    expect(passwordField()).toHaveAccessibleDescription(/^Create a password/);
    expect(screen.getByText('Please agree to the terms to continue')).toBeInTheDocument();
    expect(screen.getByLabelText('Company name')).toHaveFocus();

    await user.type(screen.getByLabelText('Company name'), 'Rekha Traders');
    await user.type(passwordField(), 'rekha1234567');
    await user.click(screen.getByRole('checkbox', { name: /I agree to the/ }));
    await user.click(setUpButton());
    expect(await screen.findByText("Don't use your email as your password")).toBeInTheDocument();
    expect(passwordField()).toHaveAttribute('aria-invalid', 'true');
  });

  it('email already used → back to step 1 with a link to sign in with that email', async () => {
    const { user, router } = await openSignUp();
    await fillAccount(user, 'dev@consultant.app');
    await fillCompany(user);
    await user.click(setUpButton());

    expect(await screen.findByText(/You already have an account\./)).toBeInTheDocument();
    expect(screen.getByLabelText('Email address')).toHaveFocus();
    expect(screen.getByLabelText('Email address')).toHaveAttribute('aria-invalid', 'true');

    await user.click(screen.getByRole('link', { name: 'Sign in instead?' }));
    await screen.findByRole('heading', { name: 'Welcome back' });
    expect(router.state.location.pathname).toBe('/login');
    expect(screen.getByLabelText('Email address')).toHaveValue('dev@consultant.app');
  });

  it('email code: wrong code clears and refocuses; right code lands on /onboarding as OWNER', async () => {
    const { user, router } = await openSignUp();
    await fillAccount(user);
    await fillCompany(user);
    await user.click(setUpButton());

    await screen.findByRole('heading', { name: 'Check your email' });
    expect(screen.getByText('rekha@acme.in')).toBeInTheDocument();
    expect(screen.getByText(/Resend code in 0:/)).toBeInTheDocument();
    expect(box(1)).toHaveFocus();

    await user.keyboard('111111');
    expect(
      await screen.findByText(
        "That code didn't work. Check the latest email from us and try again.",
      ),
    ).toBeInTheDocument();
    expect(box(1)).toHaveValue('');
    expect(box(1)).toHaveFocus();

    await user.paste(MOCK_EMAIL_CODE);
    await screen.findByRole('heading', { name: 'Tell us about your company' });
    expect(router.state.location.pathname).toBe('/onboarding');
    expect(session.get().memberships).toEqual([
      expect.objectContaining({ name: 'Rekha Traders', slug: 'rekha-traders', role: 'OWNER' }),
    ]);
  });

  it('"Use a different email" goes back to step 1 with the email focused', async () => {
    const { user } = await openSignUp();
    await fillAccount(user);
    await fillCompany(user);
    await user.click(setUpButton());
    await screen.findByRole('heading', { name: 'Check your email' });

    await user.click(screen.getByRole('button', { name: 'Use a different email' }));
    expect(await screen.findByText('Step 1 of 2')).toBeInTheDocument();
    expect(screen.getByLabelText('Email address')).toHaveFocus();
    expect(screen.getByLabelText('Email address')).toHaveValue('rekha@acme.in');
  });
});
