import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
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

const open = async (path = '/m/acme/people') => {
  const view = renderRoute(path);
  await screen.findByRole('heading', { level: 1, name: 'People' });
  return view;
};
const search = (view: { router: { state: { location: { search: string } } } }) =>
  new URLSearchParams(view.router.state.location.search);
const peopleList = () => screen.findByRole('list', { name: 'People' });
const rowNames = async () =>
  within(await peopleList())
    .getAllByRole('button')
    .map((b) => b.textContent);
const panel = () => screen.findByRole('article');
const appsOf = async (name: string) => screen.findByRole('list', { name: `${name}'s apps` });
const appRow = async (person: string, app: string) =>
  within(await appsOf(person)).getByRole('listitem', { name: new RegExp(`^${app},`) });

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

describe('People', () => {
  it('shows the board: header, chips, five people, Karan chosen', async () => {
    signInAs('ADMIN');
    await open('/m/acme/people?person=p_karan');
    expect(
      screen.getByText(
        'Pick anyone to see every app they have, when they last used it and what it costs.',
      ),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('4,210 people · 3,412 used at least one app this month'),
    ).toBeInTheDocument();

    const chips = screen.getByRole('group', { name: 'Show' });
    expect(
      within(chips)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Everyone', 'Has unused seats', 'Left the company', 'Moved team']);
    expect(within(chips).getByRole('button', { name: 'Everyone' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('searchbox', { name: 'Search people' })).toHaveAttribute(
      'placeholder',
      'Search by name, email or team',
    );

    expect(await rowNames()).toEqual([
      'ARAnanya R.Design · 5 apps · ₹31,920/yrAll in use',
      'KMKaran M.Marketing · 6 apps · ₹24,250/yrUnused seats',
      'NJNeha J.Marketing · 5 apps · ₹38,520/yrLeft',
      'SKSameer K.Finance · 4 apps · ₹30,240/yrMoved team',
      'DPDivya P.Sales · 4 apps · ₹36,720/yrUnused seats',
    ]);
    expect(screen.getByText('Showing 5 of 4,210 · sample data')).toBeInTheDocument();
    expect(within(await peopleList()).getByRole('button', { name: /^Karan M\./ })).toHaveAttribute(
      'aria-current',
      'true',
    );

    const karan = await panel();
    expect(within(karan).getByRole('heading', { name: 'Karan M.' })).toBeInTheDocument();
    expect(
      within(karan).getByText('karan@acme.example · Marketing · manager Priya N.'),
    ).toBeInTheDocument();
    expect(within(karan).getByText('Has unused seats')).toBeInTheDocument();
    expect(
      within(karan).getByText(
        'Karan uses only Acrobat from Adobe. Moving him to a single-app plan and removing Miro saves ₹9,630 a year.',
      ),
    ).toBeInTheDocument();
    const figures = within(karan).getByRole('region', { name: 'Karan M.: figures' });
    expect(figures).toHaveTextContent('Apps assigned6');
    expect(figures).toHaveTextContent('Yearly cost₹24,250');
    expect(figures).toHaveTextContent('Not used in 90 days4 · ₹18,250');
    expect(within(figures).getByText('4 · ₹18,250')).toHaveClass('text-danger');

    expect(
      within(karan).getByRole('button', { name: 'Free 4 seats · save ₹18,250' }),
    ).toBeInTheDocument();
    const adobe = await appRow('Karan M.', 'Adobe Creative Cloud');
    expect(adobe).toHaveTextContent('Last used 3 days ago · ₹9,840/yr');
    expect(adobe).toHaveTextContent('Rarely used');
    expect(
      within(adobe).getByRole('button', {
        name: 'Suggest removing Adobe Creative Cloud for Karan M.',
      }),
    ).toBeInTheDocument();
    const m365 = await appRow('Karan M.', 'Microsoft 365');
    expect(m365).toHaveTextContent('Last used today · ₹4,200/yr');
    expect(m365).toHaveTextContent('In use');
    expect(m365).toHaveTextContent('Keep');
    expect(within(m365).queryByRole('button')).not.toBeInTheDocument();
    const miro = await appRow('Karan M.', 'Miro');
    expect(miro).toHaveTextContent('Last used 118 days ago · ₹2,580/yr');
    expect(miro).toHaveTextContent('Not used');
    expect(await appRow('Karan M.', 'Slack')).toHaveTextContent('Keep');
  });

  it('opens the first person on a wide screen; clicking someone updates the URL and the panel', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    const view = await open();
    expect(await screen.findByRole('heading', { level: 2, name: 'Ananya R.' })).toBeInTheDocument();
    await user.click(within(await peopleList()).getByRole('button', { name: /^Sameer K\./ }));
    expect(search(view).get('person')).toBe('p_sameer');
    const sameer = await screen.findByRole('heading', { level: 2, name: 'Sameer K.' });
    const p = sameer.closest('article')! as HTMLElement;
    expect(within(p).getByText('Moved from Design')).toBeInTheDocument();
    expect(
      within(await appsOf('Sameer K.')).getAllByRole('button', { name: /^Reassign / }),
    ).toHaveLength(2);
  });

  it('chips filter the list and stay in the URL; search narrows it; nobody matching offers Show everyone', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    const view = await open();
    await peopleList();
    await user.click(screen.getByRole('button', { name: 'Left the company' }));
    await waitFor(async () =>
      expect(await rowNames()).toEqual(['NJNeha J.Marketing · 5 apps · ₹38,520/yrLeft']),
    );
    expect(search(view).get('filter')).toBe('left_with_seats');
    expect(screen.getByText('Showing 1 of 1 · sample data')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Moved team' }));
    await waitFor(async () => expect((await rowNames())[0]).toMatch(/^SKSameer K\./));
    expect(await rowNames()).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Everyone' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search people' }), 'divya');
    await waitFor(() => expect(search(view).get('q')).toBe('divya'));
    await waitFor(async () => expect(await rowNames()).toHaveLength(1));

    await user.clear(screen.getByRole('searchbox', { name: 'Search people' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search people' }), 'nobody here');
    expect(await screen.findByText('No one matches')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show everyone' }));
    await waitFor(async () => expect(await rowNames()).toHaveLength(5));
    expect(search(view).get('q')).toBeNull();
  });

  it('Free 4 seats sends them for approval; Undo takes them back', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    render(<Toaster />);
    await open('/m/acme/people?person=p_karan');
    await user.click(await screen.findByRole('button', { name: 'Free 4 seats · save ₹18,250' }));
    expect(
      await screen.findByText('Sent 4 seats of Karan M. for approval · ₹18,250 a year.'),
    ).toBeInTheDocument();
    await waitFor(async () =>
      expect(await appRow('Karan M.', 'Miro')).toHaveTextContent('In approval'),
    );
    expect(screen.queryByRole('button', { name: /^Free / })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Taken back. Nothing was sent.')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Free 4 seats · save ₹18,250' }),
    ).toBeInTheDocument();
    expect(await appRow('Karan M.', 'Miro')).not.toHaveTextContent('In approval');
  });

  it('Suggest removing sends one seat; it then shows In approval and appears in Approvals', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    render(<Toaster />);
    await open('/m/acme/people?person=p_karan');
    await user.click(
      await screen.findByRole('button', { name: 'Suggest removing Miro for Karan M.' }),
    );
    expect(
      await screen.findByText('Sent 1 seat of Karan M. for approval · ₹2,580 a year.'),
    ).toBeInTheDocument();
    await waitFor(async () =>
      expect(await appRow('Karan M.', 'Miro')).toHaveTextContent('In approval'),
    );
    expect(
      await screen.findByRole('button', { name: 'Free 3 seats · save ₹15,670' }),
    ).toBeInTheDocument();

    renderRoute('/m/acme/approvals');
    expect(await screen.findByText("Remove Karan M.'s Miro seat")).toBeInTheDocument();
  });

  it('a leaver: the banner says when they left and Send all for approval sends every seat', async () => {
    const user = userEvent.setup();
    signInAs('FINANCE');
    render(<Toaster />);
    await open('/m/acme/people?person=p_neha');
    const neha = await panel();
    expect(
      await within(neha).findByText('Left on 12 Nov but still has 5 seats worth ₹38,520 a year.'),
    ).toBeInTheDocument();
    expect(within(neha).getByText('Left on 12 Nov 2026')).toBeInTheDocument();
    expect(within(neha).queryByRole('button', { name: /^Free / })).not.toBeInTheDocument();
    expect(
      within(await appsOf('Neha J.')).getAllByRole('button', { name: /^Remove seat / }),
    ).toHaveLength(4);
    expect(
      within(await appsOf('Neha J.')).getByRole('button', { name: 'Reassign Slack for Neha J.' }),
    ).toBeInTheDocument();
    await user.click(within(neha).getByRole('button', { name: 'Send all for approval' }));
    expect(
      await screen.findByText('Sent 5 seats of Neha J. for approval · ₹38,520 a year.'),
    ).toBeInTheDocument();
  });

  it('a viewer sees no action buttons; an app owner only on the apps they own', async () => {
    signInAs('VIEWER');
    const { unmount } = await open('/m/acme/people?person=p_karan');
    const apps = await appsOf('Karan M.');
    expect(within(apps).queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /^Free / })).not.toBeInTheDocument();
    unmount();

    signInAs('APP_OWNER');
    await open('/m/acme/people?person=p_karan');
    const owned = await appsOf('Karan M.');
    expect(
      within(owned)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Suggest removing Miro for Karan M.']);
    expect(screen.getByRole('button', { name: 'Free 1 seat · save ₹2,580' })).toBeInTheDocument();
  });

  it('a company with nobody yet offers to connect the HR system', async () => {
    session.signIn({ accessToken: 't', user: multi.user, memberships: multi.memberships });
    await open('/m/zenith/people');
    expect(await screen.findByText('No people yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Connect your HR system' })).toHaveAttribute(
      'href',
      '/m/zenith/integrations',
    );
  });

  it('Show more pages through a longer list', async () => {
    const user = userEvent.setup();
    session.signIn({ accessToken: 't', user: dev.user, memberships: dev.memberships });
    await open('/m/nova/people');
    expect(await screen.findByText('Showing 25 of 30')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByText('Showing 30 of 30')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });

  it('a person link from another company says so, with Back to everyone', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    const view = await open('/m/acme/people?person=p_nova_1');
    expect(await screen.findByText("This person isn't in Acme Corp")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to everyone' }));
    expect(search(view).get('person')).toBeNull();
  });

  it('errors show Try again on each side, which recovers', async () => {
    const user = userEvent.setup();
    let failList = true;
    let failPerson = true;
    server.use(
      http.get('/api/people', () =>
        failList
          ? HttpResponse.json({ error: { code: 'SERVER_ERROR', message: 'x' } }, { status: 500 })
          : undefined,
      ),
      http.get('/api/people/:id', () =>
        failPerson
          ? HttpResponse.json({ error: { code: 'SERVER_ERROR', message: 'x' } }, { status: 500 })
          : undefined,
      ),
    );
    signInAs('ADMIN');
    await open('/m/acme/people?person=p_karan');
    expect(
      await screen.findByText("We couldn't load people.", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("We couldn't load this person.", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    failList = false;
    failPerson = false;
    const [first, second] = screen.getAllByRole('button', { name: 'Try again' });
    await user.click(first!);
    await user.click(second!);
    expect(await screen.findByText('Showing 5 of 4,210 · sample data')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 2, name: 'Karan M.' })).toBeInTheDocument();
  });

  it('on a phone the list fills the screen; choosing someone shows them with Back to people', async () => {
    await withMobile(async () => {
      const user = userEvent.setup();
      signInAs('ADMIN');
      await open();
      await user.click(within(await peopleList()).getByRole('button', { name: /^Karan M\./ }));
      expect(
        await screen.findByRole('heading', { level: 2, name: 'Karan M.' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('list', { name: 'People' })).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Back to people' }));
      expect(await peopleList()).toBeInTheDocument();
      expect(screen.queryByRole('article')).not.toBeInTheDocument();
    });
  });
});
