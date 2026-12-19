import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Toaster, toast } from 'sonner';
import { afterEach, vi } from 'vitest';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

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

const open = async (path = '/m/acme/notifications') => {
  render(<Toaster />);
  const view = renderRoute(path);
  await screen.findByRole('heading', { name: 'Notifications' });
  await screen.findByText('DocuSign notice date is tomorrow');
  return view;
};

describe('Notifications', () => {
  it("shows the board's words, grouped by day, with the unread count", async () => {
    signInAs('dev@consultant.app');
    await open();
    expect(screen.getByText(/Everything SpendWise told you, in one place/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Notification settings' })).toHaveAttribute(
      'href',
      '/m/acme/settings?tab=notifications',
    );
    for (const g of ['Today', 'Yesterday', 'Earlier this week']) {
      expect(screen.getByRole('heading', { name: g })).toBeInTheDocument();
    }
    const today = screen.getByRole('heading', { name: 'Today' }).closest('section')!;
    expect(within(today).getAllByRole('listitem')).toHaveLength(4);
    expect(within(today).getByText(/38 of 60 seats are unused/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unread · 4' })).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Decide: DocuSign notice date is tomorrow' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Kavya joined as Finance')).toBeInTheDocument();
  });

  it('the chips filter the list', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'Renewals' }));
    await waitFor(() =>
      expect(screen.queryByText('3 savings need your approval')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('DocuSign notice date is tomorrow')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'System' }));
    expect(await screen.findByText('Adobe connection needs attention')).toBeInTheDocument();
    expect(screen.getByText('Monthly spend summary sent')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Unread · 4' }));
    await waitFor(() =>
      expect(screen.queryByText('Monthly spend summary sent')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('2 new savings ideas')).toBeInTheDocument();
  });

  it('clicking a row marks it read, opens its page and lowers the bell count', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    const { router } = await open();
    expect(
      await screen.findByRole('button', { name: 'Notifications, 4 unread' }),
    ).toBeInTheDocument();
    await user.click(screen.getByText('3 savings need your approval'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/m/acme/approvals'));
    expect(
      await screen.findByRole('button', { name: 'Notifications, 3 unread' }),
    ).toBeInTheDocument();
  });

  it('Mark all as read clears the bell count, and Undo brings it back', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark all as read' })).toBeDisabled();
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(
      await screen.findByRole('button', { name: 'Notifications, 4 unread' }),
    ).toBeInTheDocument();
  });

  it('loads the next page when the end of the list scrolls into view', async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      id: `m${i}`,
      title: `Notification ${i}`,
      createdAt: new Date(Date.now() - i * 1000).toISOString(),
      read: true,
      page: 'overview',
      category: 'system',
    }));
    server.use(
      http.get('/api/notifications', ({ request }) => {
        const p = new URL(request.url).searchParams;
        const offset = Number(p.get('cursor') ?? 0);
        const limit = Number(p.get('limit') ?? 5);
        return HttpResponse.json({
          items: many.slice(offset, offset + limit),
          unreadCount: 0,
          nextCursor: offset + limit < many.length ? String(offset + limit) : null,
        });
      }),
    );
    let trigger: () => void = () => {};
    const original = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class {
      constructor(cb: IntersectionObserverCallback) {
        trigger = () =>
          cb(
            [{ isIntersecting: true } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
      }
      observe() {}
      disconnect() {}
      unobserve() {}
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;
    try {
      signInAs('dev@consultant.app');
      renderRoute('/m/acme/notifications');
      expect(await screen.findByText('Notification 0')).toBeInTheDocument();
      expect(screen.queryByText('Notification 25')).not.toBeInTheDocument();
      act(() => trigger());
      expect(await screen.findByText('Notification 25')).toBeInTheDocument();
    } finally {
      globalThis.IntersectionObserver = original;
    }
  });

  it('says "You\'re all caught up" when there is nothing, and offers the Overview', async () => {
    server.use(
      http.get('/api/notifications', () =>
        HttpResponse.json({ items: [], unreadCount: 0, nextCursor: null }),
      ),
    );
    signInAs('dev@consultant.app');
    renderRoute('/m/acme/notifications');
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go to Overview' })).toBeInTheDocument();
  });

  it('a chip with nothing says so and Show all goes back', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/notifications', ({ request }) =>
        new URL(request.url).searchParams.get('category') === 'renewals'
          ? HttpResponse.json({ items: [], unreadCount: 4, nextCursor: null })
          : undefined,
      ),
    );
    signInAs('dev@consultant.app');
    await open();
    await user.click(screen.getByRole('button', { name: 'Renewals' }));
    expect(await screen.findByText('No renewal notifications yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all' }));
    expect(await screen.findByText('DocuSign notice date is tomorrow')).toBeInTheDocument();
  });

  it('an error offers Try again, which recovers', async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(
      http.get('/api/notifications', () =>
        fail
          ? HttpResponse.json({ error: { code: 'SERVER_ERROR', message: 'Down' } }, { status: 500 })
          : undefined,
      ),
    );
    signInAs('dev@consultant.app');
    renderRoute('/m/acme/notifications');
    expect(
      await screen.findByText("We couldn't load your notifications.", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getAllByRole('button', { name: 'Try again' })[0]!);
    expect(await screen.findByText('DocuSign notice date is tomorrow')).toBeInTheDocument();
  });

  it('an unread row has its own dot, which goes once it is read', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    const row = () =>
      screen.getByRole('link', { name: 'Review: 3 savings need your approval' }).closest('li')!;
    expect(within(row()).getByRole('img', { name: 'Unread' })).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getAllByRole('img', { name: 'Unread' })).toHaveLength(
      4,
    );

    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() =>
      expect(within(row()).queryByRole('img', { name: 'Unread' })).not.toBeInTheDocument(),
    );
  });

  it("groups and times by the company's time zone, not the browser's", async () => {
    // 6:00 am on 5 Dec in India. A notification at 23:30 UTC on 4 Dec is 5:00 am on 5 Dec there.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T00:30:00Z'));
    try {
      server.use(
        http.get('/api/notifications', () =>
          HttpResponse.json({
            items: [
              {
                id: 'tz1',
                title: 'Slack renewal moved',
                body: null,
                createdAt: '2026-12-04T23:30:00Z',
                read: false,
                page: 'renewals',
                category: 'renewals',
                action: null,
              },
              {
                id: 'tz2',
                title: 'Zoom seats checked',
                body: null,
                createdAt: '2026-12-04T18:00:00Z',
                read: true,
                page: 'usage',
                category: 'system',
                action: null,
              },
            ],
            unreadCount: 1,
            nextCursor: null,
          }),
        ),
      );
      signInAs('dev@consultant.app');
      renderRoute('/m/acme/notifications');
      const today = (await screen.findByRole('heading', { name: 'Today' })).closest('section')!;
      expect(within(today).getByText('Slack renewal moved')).toBeInTheDocument();
      expect(within(today).getByText(/^5:00 am ·/)).toBeInTheDocument();
      // 18:00 UTC on 4 Dec is 11:30 pm on 4 Dec in India: yesterday there
      const yesterday = screen.getByRole('heading', { name: 'Yesterday' }).closest('section')!;
      expect(within(yesterday).getByText('Zoom seats checked')).toBeInTheDocument();
      expect(within(yesterday).getByText(/^11:30 pm ·/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('every role can read it', async () => {
    signInAs('finance@consultant.app');
    await open();
    expect(screen.getByRole('button', { name: 'Mark all as read' })).toBeInTheDocument();
  });

  it('keeps one readable column on a phone', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      signInAs('dev@consultant.app');
      await open();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      const today = screen.getByRole('heading', { name: 'Today' }).closest('section')!;
      expect(within(today).getAllByRole('listitem')).toHaveLength(4);
      expect(
        screen.getByRole('link', { name: 'Review: 3 savings need your approval' }),
      ).toBeInTheDocument();
    } finally {
      window.matchMedia = original;
    }
  });
});
