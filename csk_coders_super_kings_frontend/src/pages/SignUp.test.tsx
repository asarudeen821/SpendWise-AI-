import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { session } from '@/lib/session';
import { MOCK_EMAIL_CODE } from '@/mocks/data';
import { renderRoute } from '@/test/renderRoute';

/** The redesigned /signup: the same design as /login (hero, avatar, glass card), sign-up card inside. */
async function openSignUp() {
  session.clear();
  const user = userEvent.setup();
  const view = renderRoute('/signup');
  await screen.findByRole('heading', { name: 'Create your account' });
  return { user, ...view };
}

const card = () => screen.getByRole('heading', { level: 1 }).closest('.si-card') as HTMLElement;

async function toStepTwo(user: ReturnType<typeof userEvent.setup>, email = 'rekha@acme.in') {
  await user.type(screen.getByLabelText('Your full name'), 'Rekha Arora');
  await user.type(screen.getByLabelText('Email address'), email);
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByRole('heading', { name: 'Add your company' });
}

describe('Sign up page design', () => {
  it('uses the Sign in design: avatar above the glass card, hidden from screen readers', async () => {
    const { container } = await openSignUp();
    const avatar = container.querySelector('.si-logo');
    expect(avatar).not.toBeNull();
    expect(avatar).toHaveAttribute('aria-hidden', 'true');
    expect(avatar).toHaveAttribute('data-state', 'idle');
    expect(card()).not.toContainElement(avatar as HTMLElement);
    expect(avatar!.querySelectorAll('svg')).toHaveLength(2);
    // Background beams are decoration only
    const beams = container.querySelector('.si-beams')!;
    expect(beams.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(beams.querySelectorAll('.si-beam-pulse')).toHaveLength(7);
  });

  it('shows the sign-up hero: badge, headline in two lines, steps and a link to Sign in', async () => {
    const { container } = await openSignUp();
    const hero = container.querySelector('aside.si-hero') as HTMLElement;
    expect(
      within(hero).getByText('Free during your pilot · set up in minutes'),
    ).toBeInTheDocument();
    // Read as one sentence, shown as a bold line and a serif line
    expect(
      within(hero).getByText('Find your first software savings in about 10 minutes.'),
    ).toHaveClass('sr-only');
    expect(within(hero).getByText('Find your first software savings')).toBeInTheDocument();
    expect(within(hero).getByText('in about 10 minutes.')).toHaveClass('si-serif');
    // The three setup steps, in order
    const steps = within(hero)
      .getAllByRole('listitem')
      .filter((li) => li.closest('ol'));
    expect(steps.map((li) => li.textContent)).toEqual([
      expect.stringContaining('Add your company.'),
      expect.stringContaining('Upload a spreadsheet, or try sample data.'),
      expect.stringContaining('See where you can save.'),
    ]);
    expect(
      within(hero).getByRole('link', { name: 'Already have an account? Sign in' }),
    ).toHaveAttribute('href', '/login');
  });

  it('Google and Microsoft are logo-only buttons that still have a name', async () => {
    await openSignUp();
    for (const name of ['Sign up with Google', 'Sign up with Microsoft']) {
      const link = within(card()).getByRole('link', { name });
      expect(link).not.toHaveTextContent(name);
    }
  });

  it('the step headings animate word by word but are still read as one heading', async () => {
    const { user } = await openSignUp();
    const h1 = screen.getByRole('heading', { level: 1, name: 'Create your account' });
    expect(h1.querySelector('.si-gradient-word')).toHaveTextContent('account');
    await toStepTwo(user);
    const h2 = screen.getByRole('heading', { level: 1, name: 'Add your company' });
    expect(h2.querySelector('.si-gradient-word')).toHaveTextContent('company');
    expect(card()).toContainElement(h2);
  });

  it('warns when Caps Lock is on in the step 2 password box', async () => {
    const { user } = await openSignUp();
    await toStepTwo(user);
    const password = screen.getByLabelText('Create a password');
    fireEvent.keyDown(password, { key: 'A', modifierCapsLock: true });
    expect(await screen.findAllByText('Caps Lock is on')).not.toHaveLength(0);
    fireEvent.blur(password);
    await waitFor(() => expect(screen.queryAllByText('Caps Lock is on')).toHaveLength(0));
    // Not for the company name
    fireEvent.keyDown(screen.getByLabelText('Company name'), { key: 'A', modifierCapsLock: true });
    expect(screen.queryAllByText('Caps Lock is on')).toHaveLength(0);
  });

  it('the step 2 password has the same eye icon as Sign in, not a Show button with text', async () => {
    const { user } = await openSignUp();
    await toStepTwo(user);
    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle).not.toHaveTextContent(/show/i);
    await user.click(toggle);
    expect(screen.getByLabelText('Create a password')).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('the avatar reacts to a wrong code, and a right code still opens onboarding', async () => {
    const { user, container, router } = await openSignUp();
    const avatar = container.querySelector('.si-logo')!;
    await toStepTwo(user);
    await user.type(screen.getByLabelText('Company name'), 'Rekha Traders');
    await user.type(screen.getByLabelText('Create a password'), 'blue-tiger-42');
    await user.click(screen.getByRole('checkbox', { name: /I agree to the/ }));
    await user.click(screen.getByRole('button', { name: 'Set up my company' }));
    await screen.findByRole('heading', { name: 'Check your email' });

    await user.click(screen.getByRole('textbox', { name: 'Digit 1 of 6' }));
    await user.paste('111111');
    await waitFor(() => expect(avatar).toHaveAttribute('data-state', 'denied'));
    await waitFor(() => expect(avatar).toHaveAttribute('data-state', 'idle'));
    expect(router.state.location.pathname).toBe('/signup');

    await user.click(screen.getByRole('textbox', { name: 'Digit 1 of 6' }));
    await user.paste(MOCK_EMAIL_CODE);
    await waitFor(() => expect(router.state.location.pathname).toBe('/onboarding'));
  });
});
