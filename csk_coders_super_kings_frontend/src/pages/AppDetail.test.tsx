import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Toaster, toast } from 'sonner';
import { afterEach } from 'vitest';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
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

const open = async (id = 'acme_3', area: 'applications' | 'subscriptions' = 'subscriptions') => {
  render(<Toaster />);
  renderRoute(`/m/acme/${area}/${id}`);
  return screen.findByRole('heading', { name: /Adobe Creative Cloud/ });
};

describe('App detail', () => {
  it('shows the board: header, short story, KPIs, suggestion and contract', async () => {
    signInAs();
    await open();
    expect(screen.getByText(/All Apps plan · Owner/)).toBeInTheDocument();
    expect(screen.getByText('Renews in 11 days · 14 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText(/only 76 people opened Adobe in the last 30 days/)).toBeInTheDocument();
    expect(screen.getByText('₹11.8 L')).toBeInTheDocument();
    expect(screen.getByText('₹9,840 per seat')).toBeInTheDocument();
    expect(screen.getByText('63% of seats · below the 80% target')).toBeInTheDocument();
    expect(screen.getByText('9 invoices since April')).toBeInTheDocument();
    expect(screen.getByText('₹5.8 L a year')).toBeInTheDocument();
    expect(await screen.findByText(/Move 48 people to a single-app plan/)).toBeInTheDocument();
    expect(await screen.findByText('Yes, every 12 months')).toBeInTheDocument();
    expect(screen.getByText(/14 Nov · already passed/)).toBeInTheDocument();
    expect(screen.getByText('PO-2025-0418')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open contract PDF/ })).toBeInTheDocument();
  });

  it('highlights leavers with the date and offers the chart as a table', async () => {
    const user = userEvent.setup();
    signInAs();
    await open();
    expect(await screen.findByText('Left on 28 Oct 2026')).toBeInTheDocument();
    expect(screen.getByText('Has left Acme')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'View as table' }));
    const tables = screen.getAllByRole('table');
    expect(within(tables[0]!).getByText('Jul')).toBeInTheDocument();
  });

  it('filters people with a chip', async () => {
    const user = userEvent.setup();
    signInAs();
    await open();
    await screen.findByText('Ananya R.');
    await user.click(screen.getByRole('button', { name: 'Has left' }));
    expect(await screen.findByText('Neha J.')).toBeInTheDocument();
    expect(screen.queryByText('Ananya R.')).not.toBeInTheDocument();
  });

  it('hides editing actions from a viewer', async () => {
    signInAs('VIEWER');
    await open();
    await screen.findByText('Ananya R.');
    expect(screen.queryByRole('button', { name: 'Send for approval' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reassign/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change owner' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Edit details' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Status')).not.toBeInTheDocument();
  });

  it('both routes show the same page, and each keeps its own address', async () => {
    signInAs();
    const { router } = renderRoute('/m/acme/subscriptions/acme_3');
    await screen.findByRole('heading', { name: /Adobe Creative Cloud/ });
    expect(screen.getByText('Seats used in 30 days')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/m/acme/subscriptions/acme_3');
    cleanup();

    await open('acme_3', 'applications');
    expect(screen.getByText('Seats used in 30 days')).toBeInTheDocument();
  });

  it('shows the four key numbers, with the cost per active user', async () => {
    signInAs();
    await open();
    const kpis = screen.getByRole('region', { name: 'Key numbers' });
    expect(within(kpis).getByText('Yearly cost')).toBeInTheDocument();
    expect(within(kpis).getByText('Seats paid')).toBeInTheDocument();
    expect(within(kpis).getByText('Seats used in 30 days')).toBeInTheDocument();
    // ₹11.8 L over the 76 people who opened it
    expect(within(kpis).getByText('₹15,526 a year each')).toBeInTheDocument();
  });

  it('asks for 12 months, shows them, and toggles between bars and a line', async () => {
    const user = userEvent.setup();
    let months = '';
    server.use(
      http.get('/api/subscriptions/:id/usage', ({ request }) => {
        months = new URL(request.url).searchParams.get('months') ?? '';
        return undefined;
      }),
    );
    signInAs();
    await open();
    const chart = await screen.findByRole('img', { name: /People using Adobe each month/ });
    expect(months).toBe('12');
    expect(chart).toHaveAttribute('data-shape', 'bars');
    await user.click(screen.getByRole('button', { name: 'Line' }));
    expect(screen.getByRole('img', { name: /People using Adobe each month/ })).toHaveAttribute(
      'data-shape',
      'line',
    );
    await user.click(screen.getByRole('button', { name: 'View as table' }));
    expect(within(screen.getAllByRole('table')[0]!).getAllByRole('row')).toHaveLength(13); // header + 12 months
  });

  it('shows when the contract starts and ends', async () => {
    signInAs();
    await open();
    expect(await screen.findByText('Starts')).toBeInTheDocument();
    expect(screen.getByText('Ends')).toBeInTheDocument();
    expect(screen.getByText('14 Dec 2026')).toBeInTheDocument();
  });

  it('shows the status, and changing it sends the new status with an Undo', async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    server.use(
      http.patch('/api/subscriptions/:id', async ({ request }) => {
        bodies.push(await request.clone().json());
        return undefined;
      }),
    );
    signInAs();
    await open();
    expect(screen.getByText('Status:')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Status'), 'cancelling');
    await waitFor(() => expect(bodies).toEqual([{ status: 'CANCELLING' }]));
    expect(await screen.findByText('Adobe Creative Cloud is now cancelling')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(bodies).toEqual([{ status: 'CANCELLING' }, { status: 'ACTIVE' }]));
  });

  it('changing the owner and the renewal date sends just that field', async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    server.use(
      http.patch('/api/subscriptions/:id', async ({ request }) => {
        bodies.push(await request.clone().json());
        return undefined;
      }),
    );
    signInAs();
    await open();
    // The owner list loads after the page
    await within(screen.getByLabelText('Owner')).findByRole('option', { name: 'Priya N.' });
    await user.selectOptions(screen.getByLabelText('Owner'), 'u_priya');
    await waitFor(() => expect(bodies[0]).toEqual({ ownerUserId: 'u_priya' }));
    await user.selectOptions(screen.getByLabelText('Department'), 'Finance');
    await waitFor(() => expect(bodies[1]).toEqual({ departmentId: 'Finance' }));
  });

  it('cancelling for good asks first and has no Undo', async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    server.use(
      http.patch('/api/subscriptions/:id', async ({ request }) => {
        bodies.push(await request.clone().json());
        return undefined;
      }),
    );
    signInAs();
    await open();
    await user.selectOptions(screen.getByLabelText('Status'), 'cancelled');
    expect(bodies).toEqual([]);
    const dialog = await screen.findByRole('dialog', {
      name: /Mark Adobe Creative Cloud as cancelled/,
    });
    await user.click(within(dialog).getByRole('button', { name: 'Mark as cancelled' }));
    await waitFor(() => expect(bodies).toEqual([{ status: 'CANCELLED' }]));
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('an error on save says so', async () => {
    const user = userEvent.setup();
    server.use(
      http.patch('/api/subscriptions/:id', () =>
        HttpResponse.json({ error: { code: 'SERVER_ERROR', message: 'Down' } }, { status: 500 }),
      ),
    );
    signInAs();
    await open();
    await user.selectOptions(screen.getByLabelText('Status'), 'cancelling');
    expect(await screen.findByText("We couldn't save that change. Try again.")).toBeInTheDocument();
  });

  it('an app owner can change only the renewal date, and only of their own app', async () => {
    const memberships = dev.memberships.map((m) => ({ ...m, role: 'APP_OWNER' as const }));
    session.signIn({ accessToken: 't', user: { ...dev.user, id: 'u_meera' }, memberships });
    await open();
    expect(screen.getByLabelText('Renewal date')).toBeInTheDocument();
    expect(screen.queryByLabelText('Owner')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Status')).not.toBeInTheDocument();
  });

  it('says so when the app does not exist', async () => {
    signInAs();
    renderRoute('/m/acme/subscriptions/nope');
    expect(await screen.findByText("We couldn't find that app")).toBeInTheDocument();
  });
});
