import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { SearchResults } from '@/api/search';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

const RESULTS: SearchResults = {
  apps: [{ id: 's_zoom', name: 'Zoom', yearlyCost: 640000, yearlyCostFormatted: '₹6.4 L' }],
  vendors: [{ id: 'v_zoom', name: 'Zoom Video' }],
  people: [{ id: 'p_zoya', name: 'Zoya Khan', team: 'Finance' }],
  contracts: [{ id: 'c_zoom', title: 'Zoom', vendor: 'Zoom Video' }],
};

/** Answers every search with RESULTS and remembers what was asked. */
function stubSearch() {
  const asked: string[] = [];
  server.use(
    http.get('/api/search', ({ request }) => {
      asked.push(new URL(request.url).searchParams.get('q') ?? '');
      return HttpResponse.json(RESULTS);
    }),
  );
  return asked;
}

function signIn() {
  const dev = mockAccounts['dev@consultant.app']!;
  session.signIn({
    accessToken: `mock-access.${btoa('dev@consultant.app')}.1`,
    user: dev.user,
    memberships: dev.memberships,
  });
}

async function openPalette() {
  const user = userEvent.setup();
  signIn();
  const view = renderRoute('/m/acme/overview');
  await screen.findByRole('button', { name: 'Search (Ctrl K)' });
  await user.keyboard('{Control>}k{/Control}');
  const box = await screen.findByRole('combobox', {
    name: 'Search pages, apps, vendors, people and contracts',
  });
  return { user, box, ...view };
}

const group = (name: string) => screen.getByRole('group', { name });
const selectedOption = () =>
  screen.getAllByRole('option').find((o) => o.getAttribute('aria-selected') === 'true');

describe('Search palette (Ctrl K)', () => {
  it('keeps the page list, and asks the server only from 2 characters, once typing pauses', async () => {
    const asked = stubSearch();
    const { user, box } = await openPalette();
    expect(within(group('Pages')).getByRole('option', { name: 'Overview' })).toBeInTheDocument();

    await user.type(box, 'z');
    // Wait past the 250 ms pause: one character never goes to the server
    await new Promise((r) => setTimeout(r, 400));
    expect(asked).toEqual([]);

    await user.type(box, 'oo');
    await screen.findByRole('group', { name: 'Apps' });
    // Typed quickly, so only the last words were sent
    expect(asked).toEqual(['zoo']);
  });

  it('shows Apps, Vendors, People and Contracts with an icon, a name and one detail', async () => {
    stubSearch();
    const { user, box } = await openPalette();
    await user.type(box, 'zo');

    const apps = await screen.findByRole('group', { name: 'Apps' });
    expect(within(apps).getByRole('option')).toHaveTextContent('Zoom₹6.4 L a year');
    expect(within(group('Vendors')).getByRole('option')).toHaveTextContent('Zoom VideoVendor');
    expect(within(group('People')).getByRole('option')).toHaveTextContent('Zoya KhanFinance');
    expect(within(group('Contracts')).getByRole('option')).toHaveTextContent('ZoomZoom Video');
    // Groups in order, each row with an icon (hidden from screen readers)
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-labelledby'))).toHaveLength(
      4,
    );
    for (const option of screen.getAllByRole('option')) {
      expect(option.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it('arrow keys move across groups and wrap; Enter opens the highlighted result', async () => {
    stubSearch();
    const { user, box, router } = await openPalette();
    await user.type(box, 'zo');
    await screen.findByRole('group', { name: 'Contracts' });

    expect(selectedOption()).toHaveTextContent('Zoom₹6.4 L a year');
    expect(box).toHaveAttribute('aria-activedescendant', selectedOption()!.id);

    await user.keyboard('{ArrowDown}');
    expect(selectedOption()).toHaveTextContent('Zoom Video');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(selectedOption()).toHaveTextContent('ZoomZoom Video'); // the contract, last
    await user.keyboard('{ArrowDown}');
    expect(selectedOption()).toHaveTextContent('Zoom₹6.4 L a year'); // back to the top
    await user.keyboard('{ArrowUp}');
    expect(selectedOption()).toHaveTextContent('ZoomZoom Video');
    await user.keyboard('{ArrowUp}');
    expect(selectedOption()).toHaveTextContent('Zoya Khan');

    await user.keyboard('{ArrowUp}{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/m/acme/vendors'));
    expect(router.state.location.search).toBe('?vendor=v_zoom');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('each kind of result opens its own page', async () => {
    stubSearch();
    const targets: [string, string, string][] = [
      ['Apps', '/m/acme/subscriptions/s_zoom', ''],
      ['People', '/m/acme/people', '?person=p_zoya'],
      ['Contracts', '/m/acme/contracts', '?contract=c_zoom'],
    ];
    for (const [name, pathname, search] of targets) {
      const { user, box, router, unmount } = await openPalette();
      await user.type(box, 'zo');
      await user.click(within(await screen.findByRole('group', { name })).getByRole('option'));
      await waitFor(() => expect(router.state.location.pathname).toBe(pathname));
      expect(router.state.location.search).toBe(search);
      unmount();
    }
  });

  it('Enter on a page still opens that page', async () => {
    stubSearch();
    const { user, box, router } = await openPalette();
    await user.type(box, 'Rene');
    expect(selectedOption()).toHaveTextContent('Renewals');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/m/acme/renewals'));
  });

  it('Esc closes and starts empty next time', async () => {
    stubSearch();
    const { user, box } = await openPalette();
    await user.type(box, 'zo');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument());
    await user.keyboard('{Control>}k{/Control}');
    expect(await screen.findByRole('combobox')).toHaveValue('');
  });

  it('finds the company’s own data from the mock: apps by name, people by email', async () => {
    const { user, box } = await openPalette();
    await user.type(box, 'salesforce');
    const apps = await screen.findByRole('group', { name: 'Apps' });
    expect(within(apps).getAllByRole('option')[0]).toHaveTextContent(
      /Salesforce Sales Cloud₹[\d.,]+( L| Cr)? a year/,
    );

    await user.clear(box);
    await user.type(box, 'ananya@acme');
    const people = await screen.findByRole('group', { name: 'People' });
    expect(within(people).getByRole('option')).toHaveTextContent('Ananya R.');
  });

  it('says when nothing matches', async () => {
    server.use(
      http.get('/api/search', () =>
        HttpResponse.json({ apps: [], vendors: [], people: [], contracts: [] }),
      ),
    );
    const { user, box } = await openPalette();
    await user.type(box, 'qqzz');
    expect(await screen.findByText('Nothing matches "qqzz".')).toBeInTheDocument();
  });

  it('an error offers Try again, and the pages still work', async () => {
    let fail = true;
    server.use(
      http.get('/api/search', () =>
        fail
          ? HttpResponse.json({ error: { code: 'SERVER_ERROR', message: 'Down' } }, { status: 500 })
          : HttpResponse.json(RESULTS),
      ),
    );
    const { user, box } = await openPalette();
    await user.type(box, 'zo');
    expect(
      await screen.findByText(/We couldn.t search your company right now/, {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('group', { name: 'Apps' })).toBeInTheDocument();
  });
});

describe('Search palette: limits and links', () => {
  it('shows at most 8 results in a group', async () => {
    server.use(
      http.get('/api/search', () =>
        HttpResponse.json({
          ...RESULTS,
          vendors: Array.from({ length: 10 }, (_, i) => ({
            id: `v_${i}`,
            name: `Zoom reseller ${i}`,
          })),
        } satisfies SearchResults),
      ),
    );
    const { user, box } = await openPalette();
    await user.type(box, 'zo');
    const vendors = await screen.findByRole('group', { name: 'Vendors' });
    expect(within(vendors).getAllByRole('option')).toHaveLength(8);
  });

  it('an app opens as subscriptions/:id and stays there', async () => {
    signIn();
    const { router } = renderRoute('/m/acme/subscriptions/s_zoom');
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/m/acme/subscriptions/s_zoom');
  });
});
