import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { renderRoute } from '@/test/renderRoute';

function signInAs(email: keyof typeof mockAccounts) {
  const account = mockAccounts[email]!;
  session.signIn({
    accessToken: `mock-access.${btoa(email)}.1`,
    user: account.user,
    memberships: account.memberships,
  });
}

const open = async (path = '/m/acme/integrations/add') => {
  renderRoute(path);
  await screen.findByRole('heading', { name: 'Add data manually' });
};

describe('Add data manually', () => {
  it('shows the missing-prices panel, the five kinds and the first section', async () => {
    signInAs('dev@consultant.app');
    await open();
    expect(await screen.findByText('2 subscriptions have no price')).toBeInTheDocument();
    for (const k of ['Subscription', 'Employee', 'Usage', 'Invoice', 'Contract / PO']) {
      expect(screen.getByRole('button', { name: k })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Subscription' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('heading', { name: 'The app' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Import a file instead' })).toBeInTheDocument();
  });

  it('says a date that does not exist in plain words', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    const date = screen.getByLabelText(/Renewal date/);
    await user.type(date, '31/02/2027');
    await user.tab();
    expect(
      await screen.findByText("31 February isn't a real date. Try 28 Feb 2027."),
    ).toBeInTheDocument();
  });

  it('a likely duplicate asks a question, and Save waits for the answer', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    await user.type(screen.getByLabelText(/App name/), 'Miro Business');
    expect(await screen.findByText('This may already exist')).toBeInTheDocument();
    expect(screen.getByText(/Miro Business is already listed/)).toBeInTheDocument();
    expect(screen.getByText(/Say whether this is the same record/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Save' })[0]).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'It’s a separate subscription' }));
    await waitFor(() =>
      expect(screen.queryByText(/Say whether this is the same record/)).not.toBeInTheDocument(),
    );
  });

  it('shows the yearly cost as seats × price × 12', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    await user.type(screen.getByLabelText(/Seats bought/), '120');
    await user.type(screen.getByLabelText(/Price per seat \(₹\)/, { selector: '#m-price' }), '800');
    expect(await screen.findByText('₹11.5 L')).toBeInTheDocument();
    expect(screen.getByText('120 seats × ₹800 × 12 months')).toBeInTheDocument();
  });

  it('pricing a row removes it from the panel; blank rows stay', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    await screen.findByText('2 subscriptions have no price');
    const panel = screen.getByRole('region', { name: /have no price/ });
    const boxes = within(panel).getAllByLabelText(/Price per seat for/);
    await user.type(boxes[0]!, '1050');
    await user.click(within(panel).getByRole('button', { name: 'Save prices' }));
    expect(await screen.findByText('1 subscription has no price')).toBeInTheDocument();
  });

  it('Finance can add only invoices', async () => {
    signInAs('finance@consultant.app');
    await open();
    expect(screen.getByRole('button', { name: 'Invoice' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Subscription' })).not.toBeInTheDocument();
    expect(screen.queryByText(/have no price/)).not.toBeInTheDocument();
  });
});
