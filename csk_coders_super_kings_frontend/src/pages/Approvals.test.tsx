import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toaster, toast } from 'sonner';
import { afterEach } from 'vitest';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { renderRoute } from '@/test/renderRoute';

/** The mock API reads who you are from the access token. */
function signInAs(email: keyof typeof mockAccounts) {
  const account = mockAccounts[email]!;
  session.signIn({
    accessToken: `mock-access.${btoa(email)}.1`,
    user: account.user,
    memberships: account.memberships,
  });
}

// Toasts live in one shared store, so one left open would show up in the next test
afterEach(() => {
  toast.dismiss();
});

const open = async () => {
  render(<Toaster />);
  renderRoute('/m/acme/approvals');
  await screen.findByRole('heading', { name: 'Approvals' });
  return screen.findByRole('heading', { name: 'Move Zoom users to Teams', level: 2 });
};

describe('Approvals', () => {
  it('shows the board: groups, first approval open, step bar and your turn', async () => {
    signInAs('finance@consultant.app');
    await open();
    expect(screen.getByText(/Signed in as Kavya L\. \(Finance\)/)).toBeInTheDocument();
    for (const g of ['Waiting on you · 3', 'Changes requested · 1', 'With someone else · 2']) {
      expect(screen.getByText(g)).toBeInTheDocument();
    }
    expect(screen.getByText('APR-1042 · Waiting on you')).toBeInTheDocument();
    expect(screen.getByText('APR-1028 · Done · task created')).toBeInTheDocument();
    const steps = screen.getByRole('list', { name: 'Where this is' });
    expect(within(steps).getByText('Kavya L. (you)')).toBeInTheDocument();
    expect(
      screen.getByText(/Approving sends this to Priya N\. in Procurement/),
    ).toBeInTheDocument();
    expect(screen.getByText('Zoom from 380 to 20 seats')).toBeInTheDocument();
  });

  it('asking for changes needs a note, then moves it to Changes requested', async () => {
    const user = userEvent.setup();
    signInAs('finance@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'Ask for changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Say what needs to change/);
    await user.type(screen.getByLabelText('Add a note'), 'Please add the quote');
    await user.click(screen.getByRole('button', { name: 'Ask for changes' }));
    expect(await screen.findByText('Changes requested · 2')).toBeInTheDocument();
    expect(screen.getByText('Waiting on you · 2')).toBeInTheDocument();
  });

  it('approving sends it on and the counts update', async () => {
    const user = userEvent.setup();
    signInAs('finance@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Waiting on you · 2')).toBeInTheDocument();
    expect(screen.getByText('APR-1042 · Waiting on Procurement')).toBeInTheDocument();
  });

  it('rejecting needs a reason and a confirm, then closes it', async () => {
    const user = userEvent.setup();
    signInAs('finance@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/why you are rejecting/);
    await user.type(screen.getByLabelText('Add a reason'), 'Webinars still need Zoom');
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    await user.click(await screen.findByRole('button', { name: 'Reject and close' }));
    expect(await screen.findByText('Closed · 1')).toBeInTheDocument();
    expect(await screen.findByText('Rejected and closed')).toBeInTheDocument();
  });

  it('hides the decision buttons from someone whose turn it is not', async () => {
    signInAs('multi@consultant.app');
    render(<Toaster />);
    renderRoute('/m/acme/approvals');
    // Nothing waits for this person, so the first approval open is someone else's turn
    expect(await screen.findByRole('heading', { name: /With someone else/ })).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: 'Review Salesforce renewal', level: 2 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask for changes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Reject/ })).not.toBeInTheDocument();
  });
});
