import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import { vi } from 'vitest';
import type { Role } from '@/api/auth';
import { downloadFile } from '@/lib/csv';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { patchRenewalMock } from '@/mocks/renewalsData';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

vi.mock('@/lib/csv', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/csv')>()),
  downloadFile: vi.fn(),
}));

const dev = mockAccounts['dev@consultant.app']!;
const multi = mockAccounts['multi@consultant.app']!;

function signInAs(role: Role, account = dev, companyId = 'c_acme') {
  const m = account.memberships.find((x) => x.companyId === companyId)!;
  session.signIn({ accessToken: 't', user: account.user, memberships: [{ ...m, role }] });
}

const open = async (path = '/m/acme/renewals') => {
  const view = renderRoute(path);
  await screen.findByRole('heading', { level: 1, name: 'Renewals' });
  return view;
};
const search = (view: { router: { state: { location: { search: string } } } }) =>
  new URLSearchParams(view.router.state.location.search);
const row = (app: string) =>
  screen.findByRole('listitem', { name: new RegExp(`^${app.replace(/[+]/g, '\\+')},`) });
const appNames = () =>
  screen
    .getAllByRole('listitem')
    .filter((li) => li.id.startsWith('renewal-'))
    .map((li) => li.getAttribute('aria-label')!.split(',')[0]);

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

beforeEach(() => vi.mocked(downloadFile).mockClear());

describe('Renewals', () => {
  it('shows the board: header, tiles, chips, months and the six rows', async () => {
    signInAs('ADMIN');
    await open();
    const intro = screen.getByText(/Most contracts renew on their own\./);
    expect(intro).toHaveTextContent(
      'Most contracts renew on their own. Decide before the notice date, the last day you can still change or cancel.',
    );
    expect(within(intro).getByText('notice date').tagName).toBe('STRONG');
    expect(screen.getByRole('button', { name: 'Add to my calendar' })).toBeInTheDocument();

    const tiles = await screen.findByRole('region', { name: 'Renewal totals' });
    expect(tiles).toHaveTextContent('Renewing in 30 days₹62.9 L4 contracts');
    expect(tiles).toHaveTextContent('Renewing in 90 days₹1.06 Cr11 contracts');
    expect(tiles).toHaveTextContent('Need a decision21 notice date is tomorrow');
    expect(tiles).toHaveTextContent('Savings at stake₹17.9 Lif the ideas are approved');

    expect(screen.getByRole('button', { name: 'Everything' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Needs a decision · 2' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Being approved · 3' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'December 2026' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'January 2027' })).toBeInTheDocument();
    expect(appNames()).toEqual([
      'Zoom Business',
      'Adobe Creative Cloud',
      'Slack Business+',
      'DocuSign Business',
      'Salesforce Sales Cloud',
      'Miro Business',
    ]);

    const zoom = await row('Zoom Business');
    expect(zoom).toHaveTextContent('₹6.4 L a year · 41% of seats used · Arun K.');
    expect(zoom).toHaveTextContent('30 Nov · passed');
    expect(within(zoom).getByText('30 Nov · passed')).toHaveClass('text-danger');
    expect(zoom).toHaveTextContent('Being approved');
    expect(within(zoom).getByRole('link', { name: /See progress/ })).toHaveAttribute(
      'href',
      '/m/acme/approvals?id=APR-1042',
    );
    expect(await row('Adobe Creative Cloud')).toHaveTextContent(
      '₹11.8 L a year · 63% of seats used · Meera S.',
    );
    const slack = await row('Slack Business+');
    expect(slack).toHaveTextContent('₹2.7 L a year · 92% of seats used · Arun K.');
    expect(slack).toHaveTextContent('7 Dec · in 4 days');
    expect(slack).toHaveTextContent('Renewing as is');
    expect(within(slack).getByRole('button', { name: 'View Slack Business+' })).toBeInTheDocument();
    const docusign = await row('DocuSign Business');
    expect(docusign).toHaveTextContent('₹2.7 L a year · 37% of seats used · Kavya L.');
    expect(within(docusign).getByText('Tomorrow, 4 Dec')).toHaveClass('text-danger');
    expect(docusign).toHaveTextContent('Needs a decision');
    expect(docusign).toHaveTextContent('Suggested: Renew with fewer seats (25)');
    expect(
      within(docusign).getByRole('button', { name: 'Decide now on DocuSign Business' }),
    ).toBeInTheDocument();
    const sf = await row('Salesforce Sales Cloud');
    expect(sf).toHaveTextContent('₹42.0 L a year · 88% of seats used · Priya N.');
    expect(sf).toHaveTextContent('15 Dec · in 12 days');
    const miro = await row('Miro Business');
    expect(miro).toHaveTextContent('₹3.1 L a year · 29% of seats used · Meera S.');
    expect(miro).toHaveTextContent('20 Dec · in 17 days');
  });

  it('chips filter the list and stay in the URL; an empty chip offers Show everything', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    const view = await open();
    await user.click(await screen.findByRole('button', { name: 'Needs a decision · 2' }));
    expect(search(view).get('status')).toBe('needs_decision');
    await waitFor(() =>
      expect(appNames()).toEqual(['DocuSign Business', 'Salesforce Sales Cloud']),
    );

    await user.click(screen.getByRole('button', { name: 'Being approved · 3' }));
    await waitFor(() =>
      expect(appNames()).toEqual(['Zoom Business', 'Adobe Creative Cloud', 'Miro Business']),
    );

    await user.click(screen.getByRole('button', { name: 'Needs a decision · 2' }));
    await user.click(
      within(screen.getByRole('group', { name: 'Renewing within' })).getByRole('button', {
        name: '30 days',
      }),
    );
    expect(search(view).get('window')).toBe('30');
    expect(await screen.findByText('Nothing needs a decision right now')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show everything' }));
    await waitFor(() =>
      expect(appNames()).toEqual(['Zoom Business', 'Adobe Creative Cloud', 'Slack Business+']),
    );

    await user.click(
      within(screen.getByRole('group', { name: 'Renewing within' })).getByRole('button', {
        name: '90 days',
      }),
    );
    await waitFor(() => expect(appNames()).toHaveLength(11));
  });

  it('Decide now: Change to 25 seats sends it for approval; Undo brings it back', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    render(<Toaster />);
    await open();
    await user.click(
      await screen.findByRole('button', { name: 'Decide now on DocuSign Business' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Decide on DocuSign Business' });
    expect(dialog).toHaveTextContent(
      'Renews 3 Jan 2027 · notice date tomorrow, 4 Dec · ₹2.7 L a year · 37% of seats used',
    );
    expect(dialog).toHaveTextContent('Suggested: Renew with fewer seats (25)');
    expect(within(dialog).getByRole('radio', { name: /^Change/ })).toBeChecked();
    expect(within(dialog).getByLabelText('Seats to keep')).toHaveValue('25');

    await user.click(within(dialog).getByRole('button', { name: 'Send change for approval' }));
    expect(
      await screen.findByText(/^Sent for approval as APR-1043 · saves ₹1\.5\d L a year$/),
    ).toBeInTheDocument();
    await waitFor(async () =>
      expect(await row('DocuSign Business')).toHaveTextContent('Being approved'),
    );
    expect(
      within(await row('DocuSign Business')).getByRole('link', { name: /See progress/ }),
    ).toHaveAttribute('href', '/m/acme/approvals?id=APR-1043');
    expect(screen.getByRole('button', { name: 'Being approved · 4' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(
      await screen.findByText('Taken back. DocuSign Business needs a decision again.'),
    ).toBeInTheDocument();
    await waitFor(async () =>
      expect(await row('DocuSign Business')).toHaveTextContent('Needs a decision'),
    );
  });

  it('checks the seats before sending', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    await open();
    await user.click(
      await screen.findByRole('button', { name: 'Decide now on DocuSign Business' }),
    );
    const dialog = await screen.findByRole('dialog');
    const seats = within(dialog).getByLabelText('Seats to keep');
    await user.clear(seats);
    await user.click(within(dialog).getByRole('button', { name: 'Send change for approval' }));
    expect(await within(dialog).findByText('Choose how many seats to keep')).toBeInTheDocument();
    await user.type(seats, '61');
    await user.click(within(dialog).getByRole('button', { name: 'Send change for approval' }));
    expect(
      await within(dialog).findByText('DocuSign Business has 60 seats; choose that many or fewer'),
    ).toBeInTheDocument();
  });

  it('Renew as is records who decided; View shows it', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    render(<Toaster />);
    await open();
    await user.click(
      await screen.findByRole('button', { name: 'Decide now on Salesforce Sales Cloud' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: /^Renew as is/ }));
    await user.type(within(dialog).getByLabelText('Note (optional)'), 'Price held at last year');
    await user.click(within(dialog).getByRole('button', { name: 'Renew as is' }));
    expect(await screen.findByText('Salesforce Sales Cloud will renew as is.')).toBeInTheDocument();
    await waitFor(async () =>
      expect(await row('Salesforce Sales Cloud')).toHaveTextContent('Renewing as is'),
    );
    expect(await row('Salesforce Sales Cloud')).toHaveAccessibleName(/decided by Dev K\. on /);

    await user.click(screen.getByRole('button', { name: 'View Salesforce Sales Cloud' }));
    const viewDialog = await screen.findByRole('dialog', { name: 'Salesforce Sales Cloud' });
    expect(viewDialog).toHaveTextContent(/Renew as is · decided by Dev K\. on \d{1,2} \w{3} \d{4}/);
    expect(viewDialog).toHaveTextContent('Price held at last year');
  });

  it('a decided row shows who decided (Slack, by Arun K.)', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    await open();
    expect(await row('Slack Business+')).toHaveAccessibleName(
      /Renew as is · decided by Arun K\. on 1 Dec 2026/,
    );
    await user.click(screen.getByRole('button', { name: 'View Slack Business+' }));
    expect(await screen.findByRole('dialog', { name: 'Slack Business+' })).toHaveTextContent(
      'Renew as is · decided by Arun K. on 1 Dec 2026',
    );
  });

  it('a past notice date renews automatically: only Renew is offered and there is no calendar button', async () => {
    const user = userEvent.setup();
    patchRenewalMock('c_acme', 'r_zoom', { approvalRef: null });
    signInAs('ADMIN');
    await open();
    const zoom = await row('Zoom Business');
    expect(zoom).toHaveTextContent('Notice date passed: renews automatically');
    expect(within(zoom).queryByRole('button', { name: /to my calendar/ })).not.toBeInTheDocument();
    await user.click(within(zoom).getByRole('button', { name: 'Decide on Zoom Business' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('The notice date has passed, so it renews automatically.');
    expect(within(dialog).getAllByRole('radio')).toHaveLength(1);
    expect(within(dialog).getByRole('radio', { name: /^Renew as is/ })).toBeChecked();
  });

  it('downloads a notice date, or every one in the window, as a calendar file', async () => {
    const user = userEvent.setup();
    signInAs('ADMIN');
    render(<Toaster />);
    await open();
    await user.click(
      await screen.findByRole('button', {
        name: 'Add the DocuSign Business notice date to my calendar',
      }),
    );
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(1));
    const [name, text, type] = vi.mocked(downloadFile).mock.calls[0]!;
    expect(name).toBe('docusign-business-notice.ics');
    expect(type).toBe('text/calendar;charset=utf-8');
    expect(text).toContain('DTSTART;VALUE=DATE:20261204');
    expect(text).toContain('TRIGGER:-P2D');
    expect(
      await screen.findByText('Added to your downloads: open it to add to your calendar.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add to my calendar' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(2));
    const [allName, allText] = vi.mocked(downloadFile).mock.calls[1]!;
    expect(allName).toBe('renewal-notice-dates-60-days.ics');
    expect((allText.match(/BEGIN:VEVENT/g) ?? []).length).toBe(4); // Slack, DocuSign, Salesforce, Miro
  });

  it('a link with ?vendor= picks out that row and puts focus on it', async () => {
    signInAs('ADMIN');
    await open('/m/acme/renewals?vendor=docusign');
    const docusign = await row('DocuSign Business');
    await waitFor(() => expect(docusign).toHaveFocus());
    expect(docusign).toHaveClass('bg-primary/5');
  });

  it('a viewer sees View and calendar buttons but no Decide; an app owner decides only their own apps', async () => {
    signInAs('VIEWER');
    const view = await open();
    await row('DocuSign Business');
    expect(screen.queryByRole('button', { name: /^Decide/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View DocuSign Business' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Add the DocuSign Business notice date to my calendar' }),
    ).toBeInTheDocument();
    view.unmount();

    signInAs('APP_OWNER', multi);
    await open('/m/acme/renewals?window=90');
    expect(
      await screen.findByRole('button', { name: 'Decide on Figma Organization' }),
    ).toBeInTheDocument(); // Meera's
    expect(
      screen.queryByRole('button', { name: 'Decide now on DocuSign Business' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View DocuSign Business' })).toBeInTheDocument();
  });

  it('a company with no subscriptions offers to add them', async () => {
    signInAs('ADMIN', multi, 'c_zenith');
    await open('/m/zenith/renewals');
    expect(await screen.findByText('No renewals yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add your subscriptions' })).toHaveAttribute(
      'href',
      '/m/zenith/subscriptions',
    );
  });

  it('an error shows Try again, which recovers', async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(
      http.get('/api/renewals', () =>
        fail
          ? HttpResponse.json({ error: { code: 'SERVER_ERROR', message: 'x' } }, { status: 500 })
          : undefined,
      ),
    );
    signInAs('ADMIN');
    await open();
    expect(
      await screen.findByText("We couldn't load renewals.", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await row('DocuSign Business')).toBeInTheDocument();
  });

  it('shows skeletons while loading', async () => {
    server.use(http.get('/api/renewals', () => new Promise(() => {})));
    signInAs('ADMIN');
    await open();
    expect(screen.getByTestId('kpi-skeleton')).toBeInTheDocument();
    expect(screen.getByTestId('renewals-skeleton')).toBeInTheDocument();
  });

  it('the timeline has a dot per renewal on a wide screen, and is hidden on a phone', async () => {
    signInAs('ADMIN');
    const view = await open();
    const strip = await screen.findByRole('region', { name: 'Renewal timeline' });
    expect(
      within(strip).getByRole('button', {
        name: 'Zoom Business renews 7 Dec 2026, being approved',
      }),
    ).toBeInTheDocument();
    expect(
      within(strip).getByRole('button', {
        name: 'DocuSign Business renews 3 Jan 2027, needs a decision',
      }),
    ).toBeInTheDocument();
    view.unmount();

    await withMobile(async () => {
      await open();
      await row('DocuSign Business');
      expect(screen.queryByRole('region', { name: 'Renewal timeline' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Decide now on DocuSign Business' })).toHaveClass(
        'w-full',
      );
    });
  });

  it('the sidebar marks Renewals as the current page', async () => {
    signInAs('ADMIN');
    await open();
    const current = () =>
      screen
        .getAllByRole('link', { name: /^Renewals/ })
        .find((l) => l.getAttribute('aria-current') === 'page');
    expect(current()).toBeDefined();
    await waitFor(() => expect(current()).toHaveTextContent('Renewals7')); // the nav count arrives after the page
  });
});
