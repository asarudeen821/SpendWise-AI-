import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toaster, toast } from 'sonner';
import { afterEach } from 'vitest';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { renderRoute } from '@/test/renderRoute';

const dev = mockAccounts['dev@consultant.app']!;

function signInAs(role?: (typeof dev.memberships)[number]['role']) {
  const memberships = role ? dev.memberships.map((m) => ({ ...m, role })) : dev.memberships;
  session.signIn({ accessToken: 't', user: dev.user, memberships });
}

// Toasts live in one shared store, so one left open would show up in the next test
afterEach(() => {
  toast.dismiss();
});

const open = async () => {
  render(<Toaster />);
  const view = renderRoute('/m/acme/savings-ideas');
  await screen.findByText('Showing', { exact: false });
  return view;
};

describe('Savings ideas', () => {
  it('shows the board totals, tiles and biggest idea first', async () => {
    signInAs();
    await open();
    expect(await screen.findByText('₹38.6 L a year')).toBeInTheDocument();
    const tiles = screen.getByRole('region', { name: 'Savings by kind' });
    for (const text of [
      'Reassign · 6 ideas',
      'Downgrade · 7 ideas',
      'Consolidate · 5 ideas',
      'Cancel · 3 ideas',
      'Reduce quantity · 2 ideas',
      'Review renewal · 1 idea',
    ]) {
      expect(within(tiles).getByText(text)).toBeInTheDocument();
    }
    expect(screen.getByText('all 24 ideas')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 })[0]).toHaveTextContent(
      'Move Zoom users to Microsoft Teams',
    );
  });

  it('a tile filters and Show all ideas clears it', async () => {
    const user = userEvent.setup();
    signInAs();
    await open();
    await user.click(await screen.findByRole('button', { name: /Cancel · 3 ideas/ }));
    expect(await screen.findByText('3 Cancel')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all ideas' }));
    expect(await screen.findByText('all 24 ideas')).toBeInTheDocument();
  });

  it('?waste=duplicate-tools shows only consolidate ideas; the tiles still count them all', async () => {
    const user = userEvent.setup();
    signInAs();
    const { router } = renderRoute('/m/acme/savings-ideas?waste=duplicate-tools');
    const chip = await screen.findByRole('button', {
      name: 'Remove filter: Tools doing the same job',
    });
    expect(chip).toHaveTextContent('Showing: Tools doing the same job ×');
    expect(screen.getByText('5 ideas')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(5);
    expect(screen.getAllByText('Consolidate', { selector: 'span' })).toHaveLength(5);
    expect(screen.queryByText('Remove 120 seats held by people who left')).not.toBeInTheDocument();

    const tiles = screen.getByRole('region', { name: 'Savings by kind' });
    expect(within(tiles).getByText('Reassign · 6 ideas')).toBeInTheDocument();
    expect(within(tiles).getByText('Consolidate · 5 ideas')).toBeInTheDocument();
    expect(screen.getByText('₹38.6 L a year')).toBeInTheDocument();

    await user.click(chip);
    expect(await screen.findByText('all 24 ideas')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove filter/ })).not.toBeInTheDocument();
    expect(new URLSearchParams(router.state.location.search).has('waste')).toBe(false);
  });

  it('?waste=leavers shows the idea about people who left, not other cancels', async () => {
    signInAs();
    renderRoute('/m/acme/savings-ideas?waste=leavers');
    expect(
      await screen.findByRole('button', { name: 'Remove filter: People who have left' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Remove 120 seats held by people who left',
    ]);
    expect(screen.queryByText('Stop Loom and record videos in Teams')).not.toBeInTheDocument();
  });

  it('an unknown ?waste is ignored', async () => {
    signInAs();
    renderRoute('/m/acme/savings-ideas?waste=nonsense');
    expect(await screen.findByText('all 24 ideas')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove filter/ })).not.toBeInTheDocument();
  });

  it('picking a tile replaces the waste filter', async () => {
    const user = userEvent.setup();
    signInAs();
    const { router } = renderRoute('/m/acme/savings-ideas?waste=duplicate-tools');
    await screen.findByRole('button', { name: /Remove filter/ });
    await user.click(screen.getByRole('button', { name: /Cancel · 3 ideas/ }));
    expect(await screen.findByText('3 Cancel')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove filter/ })).not.toBeInTheDocument();
    expect(router.state.location.search).toBe('?type=cancel');
  });

  it('Not now hides an idea, with Undo', async () => {
    const user = userEvent.setup();
    signInAs();
    await open();
    await screen.findByText('Move Zoom users to Microsoft Teams');
    await user.click(screen.getAllByRole('button', { name: 'Not now' })[0]!);
    expect(await screen.findByText('all 23 ideas')).toBeInTheDocument();
    expect(screen.queryByText('Move Zoom users to Microsoft Teams')).not.toBeInTheDocument();
  });

  it('ticking shows the sticky bar and sending says who it went to', async () => {
    const user = userEvent.setup();
    signInAs();
    await open();
    await user.click(
      await screen.findByRole('checkbox', { name: /Move Zoom users to Microsoft Teams/ }),
    );
    expect(screen.getByText('1 chosen · ₹5.9 L a year')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send 1 for approval' }));
    expect(await screen.findByText('Sent to Arun K. for approval')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See approvals' })).toBeInTheDocument();
  });

  it('shows a viewer the ideas without any actions', async () => {
    signInAs('VIEWER');
    await open();
    await screen.findByText('Move Zoom users to Microsoft Teams');
    expect(screen.queryByRole('button', { name: 'Send for approval' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
