import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { createQueryClient } from '@/lib/queryClient';
import { session } from '@/lib/session';
import { routes } from '@/router';
import { renderRoute } from '@/test/renderRoute';

/** The redesigned /login: avatar above the card, logo-only SSO, eye icon for the password. */
async function openSignIn() {
  session.clear();
  const user = userEvent.setup();
  const view = renderRoute('/login');
  await screen.findByRole('heading', { name: 'Welcome back' });
  return { user, ...view };
}

const card = () => screen.getByRole('heading', { name: 'Welcome back' }).closest('.si-card')!;

describe('Sign in page design', () => {
  it('shows the avatar above the card, not inside it, and hides it from screen readers', async () => {
    const { container } = await openSignIn();
    const avatar = container.querySelector('.si-logo');
    expect(avatar).not.toBeNull();
    expect(avatar).toHaveAttribute('aria-hidden', 'true');
    expect(card()).not.toContainElement(avatar as HTMLElement);
    // A person icon now, not the "S" letter mark
    expect(avatar).not.toHaveTextContent('S');
    expect(avatar!.querySelectorAll('svg')).toHaveLength(2);
  });

  it('Google and Microsoft are logo-only buttons that still have a name', async () => {
    await openSignIn();
    for (const name of ['Continue with Google', 'Continue with Microsoft']) {
      const link = within(card() as HTMLElement).getByRole('link', { name });
      expect(link).toHaveAttribute('title', name);
      expect(link).not.toHaveTextContent(name);
    }
  });

  it('the password has an eye icon, not a Show button with text', async () => {
    const { user } = await openSignIn();
    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle).not.toHaveTextContent(/show/i);
    await user.click(toggle);
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('the avatar reacts to a wrong password (red ring and shake), and stays on /login', async () => {
    const { user, container, router } = await openSignIn();
    const avatar = container.querySelector('.si-logo')!;
    expect(avatar).toHaveAttribute('data-state', 'idle');
    await user.type(screen.getByLabelText('Email address'), 'dev@consultant.app');
    await user.type(screen.getByLabelText('Password'), 'wrong{Enter}');
    await waitFor(() => expect(avatar).toHaveAttribute('data-state', 'denied'));
    await waitFor(() => expect(avatar).toHaveAttribute('data-state', 'idle'));
    expect(router.state.location.pathname).toBe('/login');
  });

  it('warns when Caps Lock is on while typing the password, and stops when it is off', async () => {
    await openSignIn();
    const password = screen.getByLabelText('Password');
    fireEvent.keyDown(password, { key: 'A', modifierCapsLock: true });
    expect(await screen.findAllByText('Caps Lock is on')).not.toHaveLength(0);
    fireEvent.keyUp(password, { key: 'a', modifierCapsLock: false });
    await waitFor(() => expect(screen.queryAllByText('Caps Lock is on')).toHaveLength(0));
    // Typing in the email box never shows it
    fireEvent.keyDown(screen.getByLabelText('Email address'), { key: 'A', modifierCapsLock: true });
    expect(screen.queryAllByText('Caps Lock is on')).toHaveLength(0);
  });

  it('the heading is still read as "Welcome back", and the glass cards are decoration only', async () => {
    const { container } = await openSignIn();
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeInTheDocument();
    // The hero shows the headline in two styled lines, but it is read as one sentence
    expect(screen.getByText('Every software subscription. One clear view.')).toHaveClass('sr-only');
    expect(
      container.querySelector('.si-hero [aria-hidden="true"].pointer-events-none'),
    ).not.toBeNull();
  });

  it('the hero shows the badge, the headline in two lines, the apps, and a sign-up link', async () => {
    const { container } = await openSignIn();
    const hero = container.querySelector('.si-hero') as HTMLElement;
    expect(within(hero).getByText('Pilot results and smart alerts are here')).toBeInTheDocument();
    expect(within(hero).getByText('Every software subscription.')).toBeInTheDocument();
    expect(within(hero).getByText('One clear view.')).toBeInTheDocument();
    for (const app of ['Slack', 'Figma', 'Notion', 'Salesforce', 'Zoom', 'Google Workspace']) {
      expect(within(hero).getByText(app)).toBeInTheDocument();
    }
    expect(within(hero).getByRole('link', { name: 'New here? Add your company' })).toHaveAttribute(
      'href',
      '/signup',
    );
  });

  it('the background beams and dot grid are decoration only', async () => {
    const { container } = await openSignIn();
    const beams = container.querySelector('main .si-beams')!;
    expect(beams.querySelectorAll('.si-beam-pulse')).toHaveLength(7);
    expect(beams.closest('[aria-hidden="true"]')).toHaveClass('pointer-events-none');
  });

  it('shows the "took too long" notice inside the card', async () => {
    session.clear();
    const router = createMemoryRouter(routes, {
      initialEntries: [{ pathname: '/login', state: { notice: 'expired' } }],
    });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    const notice = await screen.findByText('Your sign-in took too long. Please start again.');
    expect(card()).toContainElement(notice);
  });
});
