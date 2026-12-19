import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Toaster, toast } from 'sonner';
import { afterEach } from 'vitest';
import type { Role } from '@/api/auth';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

// Toasts live in one shared store, so one left open would show up in the next test.
afterEach(() => {
  toast.dismiss();
});

const dev = mockAccounts['dev@consultant.app']!;
const ZOOM_ID = '7d0c2f4a-1b2c-4e5f-8a01-000000000004';

function signInAs(role: Role = 'ADMIN') {
  session.signIn({
    accessToken: 't',
    user: dev.user,
    memberships: [{ ...dev.memberships[0]!, role }],
  });
}

const open = async (path = '/m/acme/licences') => {
  render(<Toaster />);
  const view = renderRoute(path);
  await screen.findByRole('region', { name: 'Seat totals' });
  return view;
};

/** The app names in the list, in order (table rows or phone cards). */
const appNames = () =>
  screen
    .getAllByRole('img', { name: /used in the last 30 days/ })
    .map((bar) => bar.getAttribute('aria-label')!.split(':')[0]);

/** One app's table row. */
const row = (name: string) => screen.getByRole('row', { name: new RegExp(`^${name}`) });

/** Below 768px, as on a 360px phone. */
function withMobile(run: () => Promise<void>) {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  return run().finally(() => {
    window.matchMedia = original;
  });
}

/** Records the JSON bodies sent to POST /api/recommendations, then lets the mock answer. */
function spyOnReduce() {
  const bodies: unknown[] = [];
  server.use(
    http.post('/api/recommendations', async ({ request }) => {
      bodies.push(await request.clone().json());
      return undefined;
    }),
  );
  return bodies;
}

describe('Licences', () => {
  it('shows the seat totals, the legend and every app', async () => {
    signInAs();
    await open();
    expect(screen.getByRole('heading', { level: 1, name: 'Licences' })).toBeInTheDocument();

    const totals = screen.getByRole('region', { name: 'Seat totals' });
    for (const [label, value, note] of [
      ['Seats paid for', '4,180', 'across 86 apps'],
      ['Given to someone', '3,987', '95% of seats'],
      ['Used in last 30 days', '3,412', '82% of seats'],
      ['Not given to anyone', '193 seats', '₹4.6 L a year wasted'],
    ] as const) {
      const tile = within(totals).getByText(label).parentElement!;
      expect(within(tile).getByText(value)).toBeInTheDocument();
      expect(within(tile).getByText(note)).toBeInTheDocument();
    }

    const legend = screen.getByRole('list', { name: 'What the colours mean' });
    expect(
      within(legend)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Used in last 30 days', 'Assigned but not used', 'Paid but not assigned']);
    expect(appNames()).toHaveLength(8);
  });

  it('every seat bar says what it shows', async () => {
    signInAs();
    await open();
    expect(
      within(row('Zoom Business')).getByRole('img', {
        name: 'Zoom Business: 156 used in the last 30 days, 156 given to someone but not used, 68 paid but not given to anyone, out of 380 seats paid for',
      }),
    ).toBeInTheDocument();
    for (const bar of screen.getAllByRole('img', { name: /used in the last 30 days/ })) {
      expect(bar.getAttribute('aria-label')).toMatch(/out of [\d,]+ seats paid for$/);
    }
  });

  it('the chips narrow the list and stay in the URL', async () => {
    const user = userEvent.setup();
    signInAs();
    const { router } = await open();
    // The list reloads for each chip, so find the chips again each time
    const chip = (name: string) =>
      within(screen.getByRole('group', { name: 'Show' })).getByRole('button', { name });

    await user.click(chip('Many unused seats'));
    await waitFor(() => expect(appNames()).toHaveLength(5));
    expect(router.state.location.search).toBe('?filter=idle');
    expect(appNames()).not.toContain('Microsoft 365 E3');

    await user.click(chip('Has unassigned seats'));
    await waitFor(() => expect(router.state.location.search).toBe('?filter=unassigned'));
    await waitFor(() => expect(appNames()).toHaveLength(8));

    await user.click(chip('All apps'));
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('opening ?filter=unused (the Overview link) starts on Many unused seats', async () => {
    signInAs();
    await open('/m/acme/licences?filter=unused');
    await waitFor(() => expect(appNames()).toHaveLength(5));
    expect(screen.getByRole('button', { name: 'Many unused seats' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('Reduce adds a savings idea and the toast links to it', async () => {
    const user = userEvent.setup();
    const bodies = spyOnReduce();
    signInAs();
    const { router } = await open();
    await user.click(
      within(row('Zoom Business')).getByRole('button', { name: 'Reduce by 68 unassigned seats' }),
    );
    expect(await screen.findByText('Idea added: reduce Zoom Business by 68 seats')).toBeVisible();
    expect(bodies).toEqual([{ kind: 'REDUCE_QUANTITY', appId: ZOOM_ID, count: 68 }]);

    const link = screen.getByRole('link', { name: 'See the new idea' });
    expect(link.getAttribute('href')).toMatch(/^\/m\/acme\/savings-ideas\?idea=[0-9a-f-]{36}$/);
    const ideaId = link.getAttribute('href')!.split('idea=')[1]!;

    await user.click(link);
    expect(await screen.findByRole('heading', { level: 1, name: 'Savings ideas' })).toBeVisible();
    expect(router.state.location.search).toBe(`?idea=${ideaId}`);
    const highlighted = await screen.findByRole('listitem', { current: true });
    expect(within(highlighted).getByText('Reduce Zoom Business by 68 seats')).toBeInTheDocument();
  });

  it('the same idea twice is a gentle toast, not an error', async () => {
    const user = userEvent.setup();
    signInAs();
    await open();
    const reduce = () =>
      within(row('Miro Business')).getByRole('button', { name: 'Reduce by 24 unassigned seats' });
    await user.click(reduce());
    expect(await screen.findByText('Idea added: reduce Miro Business by 24 seats')).toBeVisible();
    await waitFor(() => expect(reduce()).toBeEnabled());
    await user.click(reduce());
    expect(await screen.findByText('That idea is already in Savings ideas')).toBeVisible();
    expect(within(row('Miro Business')).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('an error shows under that app, not as a toast', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/recommendations', () =>
        HttpResponse.json(
          {
            error: {
              code: 'TOO_MANY_SEATS',
              message: 'Zoom Business has only 50 seats that can be given up',
            },
          },
          { status: 422 },
        ),
      ),
    );
    signInAs();
    await open();
    const button = within(row('Zoom Business')).getByRole('button', {
      name: 'Reduce by 68 unassigned seats',
    });
    await user.click(button);
    const alert = await within(row('Zoom Business')).findByRole('alert');
    expect(alert).toHaveTextContent('Zoom Business has only 50 seats that can be given up');
    expect(button).toHaveAccessibleDescription(
      'Zoom Business has only 50 seats that can be given up',
    );
    expect(within(row('Miro Business')).queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/Idea added/)).not.toBeInTheDocument();
  });

  it.each(['VIEWER', 'FINANCE'] as const)('%s sees no give or reduce buttons', async (role) => {
    signInAs(role);
    await open();
    expect(screen.queryByRole('button', { name: /^Reduce by/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Give / })).not.toBeInTheDocument();
    expect(within(row('Zoom Business')).getByText('Needs an admin')).toBeInTheDocument();
    // Looking is for everyone
    expect(
      within(row('Adobe Creative Cloud')).getByRole('link', { name: 'See unused seats' }),
    ).toBeInTheDocument();
  });

  it('shows a skeleton, then an error with Try again', async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(
      http.get('/api/licences/pool', () =>
        fail
          ? HttpResponse.json({ error: { code: 'SERVER', message: 'Boom' } }, { status: 500 })
          : undefined,
      ),
    );
    signInAs();
    render(<Toaster />);
    renderRoute('/m/acme/licences');
    expect(await screen.findByRole('status', { name: 'Loading your seats' })).toBeInTheDocument();
    // A server error is tried once more before it shows
    expect(
      await screen.findByText("We couldn't load your seats.", {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('region', { name: 'Seat totals' })).toBeInTheDocument();
  });

  it('an empty group offers to show all apps', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/licences/pool', ({ request }) => {
        if (new URL(request.url).searchParams.get('filter') !== 'idle') return undefined;
        return HttpResponse.json({
          kpis: {
            apps: 86,
            paid: 4180,
            assigned: 3987,
            assignedPercent: 95,
            used: 3412,
            usedPercent: 82,
            unassigned: 193,
            unassignedValue: 460000,
            unassignedValueFormatted: '₹4.6 L',
          },
          items: [],
        });
      }),
    );
    signInAs();
    const { router } = await open('/m/acme/licences?filter=idle');
    expect(await screen.findByText('No app has many unused seats')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all apps' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    await waitFor(() => expect(appNames()).toHaveLength(8));
  });

  it('at 360px each app is a card, and Reduce still works', () =>
    withMobile(async () => {
      const user = userEvent.setup();
      signInAs();
      await open();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(appNames()).toHaveLength(8);
      const zoomCard = screen.getByRole('img', { name: /^Zoom Business:/ }).closest('li')!;
      expect(within(zoomCard).getByText('People waiting')).toBeInTheDocument();
      await user.click(
        within(zoomCard).getByRole('button', { name: 'Reduce by 68 unassigned seats' }),
      );
      expect(await screen.findByText('Idea added: reduce Zoom Business by 68 seats')).toBeVisible();
    }));
});
