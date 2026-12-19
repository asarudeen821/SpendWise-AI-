import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import type { Role } from '@/api/auth';
import type { Anomaly, NewScheduledReport } from '@/api/reports';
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

/** The dev account at Acme, with another role. */
function signInWithRole(role: Role) {
  const dev = mockAccounts['dev@consultant.app']!;
  session.signIn({
    accessToken: `mock-access.${btoa('dev@consultant.app')}.1`,
    user: dev.user,
    memberships: [{ ...dev.memberships[0]!, role }],
  });
}

const open = async (slug = 'acme') => {
  // Toasts ("Marked as checked", "created"…) show in the app's Toaster, which lives outside the routes
  render(<Toaster />);
  renderRoute(`/m/${slug}/reports`);
  await screen.findByRole('heading', { level: 1, name: 'Reports & alerts' });
  await screen.findByRole('heading', { name: 'Reports sent automatically' });
};

const findings = () => screen.findByRole('region', { name: 'Unusual spending and price changes' });

/** The table row (or phone card) of one finding. */
async function findingRow(app: string) {
  const region = await findings();
  const name = await within(region).findByText(app);
  return (name.closest('tr') ?? name.closest('li'))!;
}

/** The row of one scheduled report. */
function reportRow(name: string) {
  const region = screen.getByRole('region', { name: 'Reports sent automatically' });
  return within(region).getByText(name).closest('li')!;
}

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

describe('Reports & alerts', () => {
  it('shows the pilot results, the findings, the alerts and the reports', async () => {
    signInAs('dev@consultant.app');
    await open();
    const pilot = await screen.findByRole('region', { name: /Pilot results/ });
    expect(within(pilot).getAllByRole('heading', { level: 3 })).toHaveLength(5);
    expect(within(pilot).getByText(/Realised \(verified on invoices\)/)).toBeInTheDocument();
    expect(within(pilot).getByRole('button', { name: 'Download as PDF' })).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Alerts' })).toBeInTheDocument();
    expect(screen.getAllByRole('switch')).toHaveLength(9);
    expect(screen.getByText('Monthly spend summary')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Get it now: Monthly spend summary' }),
    ).toBeInTheDocument();
  });

  it('shows a row of each of the four finding types with its label', async () => {
    signInAs('dev@consultant.app');
    await open();
    expect(await findingRow('Salesforce Sales Cloud')).toHaveTextContent('Price going up');
    expect(await findingRow('AWS Marketplace')).toHaveTextContent('Spending jump');
    expect(await findingRow('Adobe Creative Cloud')).toHaveTextContent(
      "Bill doesn't match contract",
    );
    expect(await findingRow('Notion')).toHaveTextContent('Spend on an unknown app');
  });

  it('says who checked a finding, or "Not checked yet"', async () => {
    signInAs('dev@consultant.app');
    await open();
    const region = await findings();
    expect(within(region).getByRole('columnheader', { name: 'Checked by' })).toBeInTheDocument();
    expect(await findingRow('Figma')).toHaveTextContent(/Kavya L\. on \d{1,2} [A-Z][a-z]{2} \d{4}/);
    expect(await findingRow('Salesforce Sales Cloud')).toHaveTextContent('Not checked yet');
  });

  it('marks a finding as checked with your name, and Undo puts it back', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    const check = await screen.findByRole('button', {
      name: 'Mark as checked: Salesforce Sales Cloud',
    });
    await user.click(check);
    expect(
      await screen.findByText(/Marked as checked: Salesforce Sales Cloud/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Mark as checked: Salesforce Sales Cloud' }),
    ).not.toBeInTheDocument();
    expect(await findingRow('Salesforce Sales Cloud')).toHaveTextContent(
      `${mockAccounts['dev@consultant.app']!.user.name} on`,
    );

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(
      await screen.findByRole('button', { name: 'Mark as checked: Salesforce Sales Cloud' }),
    ).toBeInTheDocument();
    expect(await findingRow('Salesforce Sales Cloud')).toHaveTextContent('Not checked yet');
  });

  it('a finding type this screen does not know shows plainly instead of crashing', async () => {
    const odd: Anomaly = {
      id: 'an-new',
      type: 'LICENCE_SPIKE',
      app: { id: 'miro', name: 'Miro', kind: 'SUBSCRIPTION' },
      noticed: 'Something we have a brand new rule for.',
      change: '+12%',
      changePct: 12,
      amount: null,
      details: null,
      status: 'OPEN',
      checkedAt: null,
      checkedBy: null,
      detectedAt: new Date().toISOString(),
    };
    server.use(
      http.get('/api/reports/anomalies', () =>
        HttpResponse.json({ items: [odd], nextCursor: null, counts: { open: 1, checked: 0 } }),
      ),
    );
    signInAs('dev@consultant.app');
    await open();
    expect(await findingRow('Miro')).toHaveTextContent('Other finding');
    expect(screen.getByRole('heading', { name: 'Alerts' })).toBeInTheDocument();
  });

  it('shows who each alert tells, joined with commas', async () => {
    signInAs('dev@consultant.app');
    await open();
    const alerts = screen.getByRole('region', { name: 'Alerts' });
    const notice = within(alerts).getByText('Renewal notice date is near').closest('li')!;
    expect(notice).toHaveTextContent('Tells: App owners, Procurement');
    const waiting = within(alerts).getByText('Approval waiting more than 3 days').closest('li')!;
    expect(waiting).toHaveTextContent('Tells: Owners, IT admins');
  });

  it('turns an alert on', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    const sw = await screen.findByRole('switch', { name: 'Approval waiting more than 3 days' });
    expect(sw).not.toBeChecked();
    await user.click(sw);
    expect(sw).toBeChecked();
    expect(await screen.findByText(/Approval waiting more than 3 days: on/)).toBeInTheDocument();
  });

  it('shows each report with what it is, a plain schedule and its format', async () => {
    signInAs('dev@consultant.app');
    await open();
    const monthly = reportRow('Monthly spend summary');
    expect(monthly).toHaveTextContent('Spend summary · On the 1st of each month at 9:00 · next');
    expect(monthly).toHaveTextContent('PDF');
    const weekly = reportRow('Weekly renewals coming up');
    expect(weekly).toHaveTextContent('Renewals coming up · Every Monday at 9:00');
    expect(weekly).toHaveTextContent('Excel');
    expect(reportRow('Quarterly savings progress')).toHaveTextContent(
      'On the 1st of Jan, Apr, Jul and Oct at 9:00',
    );
    expect(reportRow('Monthly unused licences')).toHaveTextContent('Email');
  });

  it('creating a weekly PDF report sends exactly { name, what, cron, recipients, format }', async () => {
    const user = userEvent.setup();
    const sent: unknown[] = [];
    server.use(
      http.post('/api/reports/scheduled', async ({ request }) => {
        sent.push(await request.clone().json());
        return undefined; // the mock answers
      }),
    );
    signInAs('dev@consultant.app');
    await open();
    await user.click(await screen.findByRole('button', { name: 'New report' }));
    const dialog = await screen.findByRole('dialog');

    // The name follows the choices until it is typed over
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Monthly spend summary');
    await user.selectOptions(within(dialog).getByLabelText('How often'), 'WEEKLY');
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Weekly spend summary');
    expect(
      within(dialog)
        .getAllByRole('radio')
        .map((r) => r.closest('label')?.textContent),
    ).toEqual(['PDF', 'Excel', 'Email']);

    const to = within(dialog).getByLabelText('Send to');
    await user.clear(to);
    await user.type(to, 'Kavya@acme.example');
    await user.click(within(dialog).getByRole('radio', { name: 'PDF' }));
    await user.click(within(dialog).getByRole('button', { name: 'Create report' }));

    expect(await screen.findByText('Weekly spend summary created')).toBeInTheDocument();
    expect(sent).toEqual([
      {
        name: 'Weekly spend summary',
        what: 'SPEND_SUMMARY',
        cron: '0 9 * * 1',
        recipients: ['kavya@acme.example'],
        format: 'PDF',
      } satisfies NewScheduledReport,
    ]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(reportRow('Weekly spend summary')).toHaveTextContent(
        'Spend summary · Every Monday at 9:00',
      ),
    );
  });

  it('a name typed by hand is kept, and quarterly reports go out on the 1st of each quarter', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    await user.click(await screen.findByRole('button', { name: 'New report' }));
    const dialog = await screen.findByRole('dialog');
    const name = within(dialog).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Board pack');
    await user.selectOptions(within(dialog).getByLabelText('What'), 'ANOMALIES');
    await user.selectOptions(within(dialog).getByLabelText('How often'), 'QUARTERLY');
    expect(name).toHaveValue('Board pack');
    await user.click(within(dialog).getByRole('radio', { name: 'Email' }));
    await user.click(within(dialog).getByRole('button', { name: 'Create report' }));

    expect(await screen.findByText('Board pack created')).toBeInTheDocument();
    const row = reportRow('Board pack');
    expect(row).toHaveTextContent(
      'Unusual spending and price changes · On the 1st of Jan, Apr, Jul and Oct at 9:00',
    );
    expect(row).toHaveTextContent('Email');
  });

  it('checks the form, then shows what the server refuses', async () => {
    const user = userEvent.setup();
    signInAs('dev@consultant.app');
    await open();
    await user.click(await screen.findByRole('button', { name: 'New report' }));
    const dialog = await screen.findByRole('dialog');
    const to = within(dialog).getByLabelText('Send to');
    await user.clear(to);
    await user.type(to, 'not-an-email');
    await user.click(within(dialog).getByRole('button', { name: 'Create report' }));
    expect(await within(dialog).findByText(/Check the email addresses/)).toBeInTheDocument();

    // Someone outside the company
    await user.clear(to);
    await user.type(to, 'friend@gmail.com');
    await user.click(within(dialog).getByRole('button', { name: 'Create report' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Reports can only go to people in this company. Not found: friend@gmail.com',
    );

    // A name already in use (any case)
    await user.clear(to);
    await user.type(to, 'priya@acme.example');
    const name = within(dialog).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'monthly SPEND summary');
    await user.click(within(dialog).getByRole('button', { name: 'Create report' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'There is already a report called "Monthly spend summary"',
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('finance can check findings and set up reports, but alerts are read-only', async () => {
    signInAs('finance@consultant.app');
    await open();
    await screen.findByRole('heading', { name: 'Alerts' });
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'New report' })).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Mark as checked: Salesforce Sales Cloud' }),
    ).toBeInTheDocument();
  });

  it('a viewer reads everything but changes nothing', async () => {
    signInWithRole('VIEWER');
    await open();
    expect(await findingRow('Salesforce Sales Cloud')).toHaveTextContent('Not checked yet');
    expect(screen.queryByRole('button', { name: /^Mark as checked/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New report' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Get it now/ })).not.toBeInTheDocument();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
  });

  it('at 360px the findings are cards with their type and who checked them', async () => {
    await withMobile(async () => {
      signInAs('dev@consultant.app');
      await open();
      const region = await findings();
      expect(within(region).queryByRole('table')).not.toBeInTheDocument();
      expect(within(region).getAllByRole('listitem')).toHaveLength(7);
      const card = await findingRow('Notion');
      expect(card.tagName).toBe('LI');
      expect(card).toHaveTextContent('Spend on an unknown app');
      expect(card).toHaveTextContent('Checked by: Not checked yet');
    });
  });

  it('a company without a pilot sees an empty state, not an error', async () => {
    signInAs('dev@consultant.app');
    await open('nova');
    expect(await screen.findByText('No pilot results yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See savings ideas' })).toBeInTheDocument();
  });
});
