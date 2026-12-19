import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { Role } from '@/api/auth';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

const dev = mockAccounts['dev@consultant.app']!;
const multi = mockAccounts['multi@consultant.app']!;

function signInAs(role: Role) {
  session.signIn({
    accessToken: 't',
    user: dev.user,
    memberships: [{ ...dev.memberships[0]!, role }],
  });
}

const open = async (path = '/m/acme/usage') => {
  const view = renderRoute(path);
  await screen.findByRole('heading', { level: 1, name: 'Usage analytics' });
  return view;
};
const region = (name: string | RegExp) => screen.findByRole('region', { name });
const totals = () => screen.findByRole('region', { name: 'Usage totals' });
const search = (view: { router: { state: { location: { search: string } } } }) =>
  new URLSearchParams(view.router.state.location.search);

/** Team rows are buttons named "Engineering: 91% of seats in use, …". */
const teamButton = (team: string) =>
  screen.findByRole('button', { name: new RegExp(`^${team}: `) });

describe('Usage analytics', () => {
  it('shows the board: header, chips, KPIs, trend, teams, most and least used', async () => {
    signInAs('ADMIN');
    await open();
    expect(
      screen.getByText(/How much your software is really used, over time, by team and by app\./),
    ).toBeInTheDocument();

    const period = screen.getByRole('group', { name: 'Period' });
    expect(within(period).getByRole('button', { name: '6 months' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(period).getByRole('button', { name: '90 days' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(within(period).getByRole('button', { name: '12 months' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Team' })).toHaveDisplayValue('All teams');
    expect(screen.getByRole('searchbox', { name: 'Search an app' })).toBeInTheDocument();

    const kpis = await totals();
    expect(kpis).toHaveTextContent('People using software this month3,412');
    expect(kpis).toHaveTextContent('+3% vs last month');
    expect(kpis).toHaveTextContent('Seats in use82%');
    expect(kpis).toHaveTextContent('Target 85%');
    expect(kpis).toHaveTextContent('Apps under 50% use12');
    expect(kpis).toHaveTextContent('₹19.4 L a year');
    expect(kpis).toHaveTextContent('Apps per person6.3');
    expect(kpis).toHaveTextContent('Design uses the most: 9.1');

    const trend = await region('Seats in use, the last 6 months');
    expect(
      await within(trend).findByText(
        'Up from 74% to 82% as unused seats were removed. Still 3 points below target.',
      ),
    ).toBeInTheDocument();
    expect(within(trend).getByText('Target 85%')).toBeInTheDocument();
    expect(
      within(trend).getByText(
        'Jul: 74%, Aug: 76%, Sep: 78%, Oct: 79%, Nov: 81%, Dec: 82%. Target 85%.',
      ),
    ).toBeInTheDocument();

    const teams = await region('Seats in use by team');
    await within(teams).findAllByRole('button', { pressed: false });
    const rows = within(within(teams).getByRole('list')).getAllByRole('button');
    expect(rows.map((r) => r.textContent)).toEqual([
      'Engineering · 1,210 people · ₹78 L91%',
      'Finance · 140 people · ₹9 L88%',
      'Sales · 820 people · ₹71 L86%',
      'Support · 640 people · ₹24 L79%',
      'Design · 150 people · ₹31 L71%',
      'Marketing · 260 people · ₹22 L64%',
    ]);
    // green from 85%, primary from 70%, amber below
    const tones = rows.map((b) => b.querySelector('[data-tone]')!.getAttribute('data-tone'));
    expect(tones).toEqual(['success', 'success', 'success', 'primary', 'primary', 'warning']);

    const most = await region('Most used');
    await within(most).findByText('Microsoft 365 E3');
    expect(
      within(most)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'Microsoft 365 E397%',
      'Slack Business+92%',
      'Figma Organization91%',
      'Jira Software89%',
    ]);
    const least = await region('Least used');
    await within(least).findByText('Miro Business');
    expect(
      within(least)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'Miro BusinessSee idea29%',
      'DocuSign BusinessSee idea37%',
      'Zoom BusinessSee idea41%',
      'Adobe Creative CloudSee idea63%',
    ]);
    expect(
      within(most).getByRole('link', { name: 'Microsoft 365 E3' }).getAttribute('href'),
    ).toMatch(/^\/m\/acme\/applications\/acme_\d+$/);
  });

  it('period chips change the title, the points and the URL; 90 days is a daily line', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    const view = await open();
    await region('Seats in use, the last 6 months');
    expect(await screen.findByTestId('trend-bars')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '12 months' }));
    const year = await region('Seats in use, the last 12 months');
    await waitFor(() =>
      expect(within(year).getByText(/^Jan: 66%, .*Dec: 82%\. Target 85%\.$/)).toBeInTheDocument(),
    );
    expect(search(view).get('period')).toBe('12m');

    await user.click(screen.getByRole('button', { name: '90 days' }));
    const days = await region('Seats in use, the last 90 days');
    expect(await screen.findByTestId('trend-area')).toBeInTheDocument();
    expect(search(view).get('period')).toBe('90d');
    await user.click(within(days).getByRole('button', { name: 'Show as table' }));
    const table = await screen.findByRole('table', { name: 'Seats in use, the last 90 days' });
    expect(within(table).getAllByRole('row')).toHaveLength(91); // header + 90 days

    await user.click(screen.getByRole('button', { name: '6 months' }));
    await region('Seats in use, the last 6 months');
    expect(search(view).has('period')).toBe(false); // the default isn't written into the URL
  });

  it('clicking a team filters the whole page; clicking it again clears it', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    const view = await open();
    await user.click(await teamButton('Engineering'));

    await waitFor(() => expect(search(view).get('dept')).toBe('dept_engineering'));
    expect(screen.getByRole('combobox', { name: 'Team' })).toHaveDisplayValue('Engineering');
    expect(await teamButton('Engineering')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(async () => expect(await totals()).toHaveTextContent('Seats in use91%'));
    expect(await totals()).toHaveTextContent('Engineering uses the most: 7.4');
    const trend = await region('Seats in use, the last 6 months');
    await waitFor(() => expect(within(trend).getByText(/Dec: 91%/)).toBeInTheDocument());
    // the other teams stay listed, so another can be picked
    expect(await teamButton('Marketing')).toHaveAttribute('aria-pressed', 'false');

    await user.click(await teamButton('Engineering'));
    await waitFor(() => expect(search(view).has('dept')).toBe(false));
    await waitFor(async () => expect(await totals()).toHaveTextContent('Seats in use82%'));
  });

  it('the team select and the app search filter the page and combine', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    const view = await open();
    await teamButton('Design');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Team' }), 'Design');
    await waitFor(() => expect(search(view).get('dept')).toBe('dept_design'));
    await waitFor(async () => expect(await totals()).toHaveTextContent('Seats in use71%'));

    await user.type(screen.getByRole('searchbox', { name: 'Search an app' }), 'zoom');
    await waitFor(() => expect(search(view).get('app')).toBe('zoom'));
    expect(search(view).get('dept')).toBe('dept_design');
    const most = await region('Most used');
    await waitFor(() =>
      expect(
        within(most)
          .getAllByRole('listitem')
          .map((li) => li.querySelector('a')!.textContent),
      ).toEqual(['Zoom Business']),
    );
    // 41% for Zoom, pulled toward Design's 71% - 82% = -11 → 41 - 5.5 → 36
    expect(within(most).getByText('36%')).toBeInTheDocument();
  });

  it('a search that matches nothing offers to show everything again', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    const view = await open('/m/acme/usage?app=nothing-like-this');
    expect(await screen.findByText('No usage for this team or app')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all teams' }));
    await waitFor(() => expect(search(view).has('app')).toBe(false));
    expect(await region('Seats in use, the last 6 months')).toBeInTheDocument();
  });

  it('every chart can be shown as a table with the same numbers, and back', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    await open();
    const teams = await region('Seats in use by team');
    await within(teams).findAllByRole('button', { pressed: false });

    const toggles = screen.getAllByRole('button', { name: 'Show as table' });
    expect(toggles).toHaveLength(4);

    const trend = await region('Seats in use, the last 6 months');
    await user.click(within(trend).getByRole('button', { name: 'Show as table' }));
    const t1 = within(trend).getByRole('table', { name: 'Seats in use, the last 6 months' });
    expect(within(t1).getByRole('row', { name: /Jul 74%/ })).toBeInTheDocument();
    expect(within(t1).getByRole('row', { name: /Dec 82%/ })).toBeInTheDocument();
    expect(within(trend).getByRole('button', { name: 'Show as chart' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(within(teams).getByRole('button', { name: 'Show as table' }));
    const t2 = within(teams).getByRole('table');
    expect(within(t2).getByRole('rowheader', { name: 'Engineering' })).toBeInTheDocument();
    expect(within(t2).getByRole('row', { name: /Marketing 260 ₹22 L 64%/ })).toBeInTheDocument();

    const least = await region('Least used');
    await user.click(within(least).getByRole('button', { name: 'Show as table' }));
    expect(
      within(within(least).getByRole('table')).getByRole('row', { name: /Miro Business 29%/ }),
    ).toBeInTheDocument();

    await user.click(within(trend).getByRole('button', { name: 'Show as chart' }));
    expect(within(trend).queryByRole('table')).not.toBeInTheDocument();
    expect(within(trend).getByTestId('trend-bars')).toBeInTheDocument();
  });

  it('"See idea" opens Savings ideas with that idea highlighted', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    const view = await open();
    const least = await region('Least used');
    const link = await within(least).findByRole('link', { name: 'See idea for Miro Business' });
    expect(link).toHaveAttribute('href', '/m/acme/savings-ideas?idea=idea_4');
    await user.click(link);
    await screen.findByRole('heading', { level: 1, name: 'Savings ideas' });
    expect(view.router.state.location.pathname).toBe('/m/acme/savings-ideas');
    const card = await screen.findByText('Stop Miro and use the whiteboard in Microsoft 365');
    const item = card.closest('li')!;
    await waitFor(() => expect(item).toHaveAttribute('aria-current', 'true'));
    expect(document.activeElement).toBe(item);
  });

  it.each(['VIEWER', 'FINANCE', 'APP_OWNER'] as Role[])('%s sees the whole page', async (role) => {
    signInAs(role);
    await open();
    expect(await totals()).toHaveTextContent('Seats in use82%');
    expect(await region('Seats in use by team')).toBeInTheDocument();
    expect(await region('Least used')).toBeInTheDocument();
  });

  it('a company with no usage yet offers to connect Microsoft 365', async () => {
    session.signIn({ accessToken: 't', user: multi.user, memberships: multi.memberships });
    await open('/m/zenith/usage');
    expect(await screen.findByText('No usage data yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Connect Microsoft 365' })).toHaveAttribute(
      'href',
      '/m/zenith/integrations',
    );
    expect(
      screen.queryByRole('region', { name: /Seats in use, the last/ }),
    ).not.toBeInTheDocument();
  });

  it('an error in one card shows Try again there, which recovers, while the rest of the page works', async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(
      http.get('/api/usage/trend', () =>
        fail
          ? HttpResponse.json({ error: { code: 'SERVER_ERROR', message: 'Down' } }, { status: 500 })
          : undefined,
      ),
    );
    signInAs('ADMIN');
    await open();
    const trend = await region('Seats in use, the last 6 months');
    expect(
      await within(trend).findByText("We couldn't load seats in use.", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(await totals()).toHaveTextContent('Seats in use82%');
    expect(await region('Most used')).toBeInTheDocument();
    fail = false;
    await user.click(within(trend).getByRole('button', { name: 'Try again' }));
    expect(await within(trend).findByText(/^Up from 74% to 82%/)).toBeInTheDocument();
  });

  it('shows skeletons while loading', async () => {
    signInAs('ADMIN');
    renderRoute('/m/acme/usage');
    expect(await screen.findByTestId('kpi-skeleton')).toBeInTheDocument();
    expect(screen.getAllByTestId('chart-skeleton').length).toBeGreaterThan(0);
    await totals();
  });

  it('shows tables as stacked lists on small screens', async () => {
    const user = userEvent.setup();
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      signInAs('ADMIN');
      await open();
      const teams = await region('Seats in use by team');
      await within(teams).findAllByRole('button', { pressed: false });
      await user.click(within(teams).getByRole('button', { name: 'Show as table' }));
      expect(within(teams).queryByRole('table')).not.toBeInTheDocument();
      const list = within(teams).getByRole('list', { name: 'Seats in use by team' });
      expect(list).toHaveTextContent('Engineering');
      expect(list).toHaveTextContent('91%');
    } finally {
      window.matchMedia = original;
    }
  });
});
