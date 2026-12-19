import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { toast } from 'sonner';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { login } from '@/api/auth';
import { normalizeSession } from '@/api/normalize';
import { session } from '@/lib/session';
import { buildDemoSubscriptionsCsv } from '@/mocks/onboarding';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

/*
 * jsdom's FormData and File can't be sent through Node's fetch, so file uploads would
 * never reach the mock server. Use Node's own classes in this file, as a browser would.
 */
const NodeFormData = (
  await new Response('a=1', {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  }).formData()
).constructor as typeof FormData;
beforeAll(() => {
  vi.stubGlobal('FormData', NodeFormData);
  vi.stubGlobal('File', NodeFile);
  vi.stubGlobal('Blob', NodeBlob);
});
afterAll(() => vi.unstubAllGlobals());

async function signInAs(email: string) {
  const res = await login({ email, password: 'pw', remember: false });
  if (res.requires2fa) throw new Error('2FA account');
  session.signIn(normalizeSession(res));
}

/** setup@ owns Acme Corp, which hasn't been set up yet. */
async function openWizard(email = 'setup@consultant.app', path = '/onboarding') {
  await signInAs(email);
  const user = userEvent.setup({ applyAccept: false });
  const view = renderRoute(path);
  return { user, ...view };
}

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const steps = () => within(screen.getByRole('list', { name: 'Setup steps' }));

async function finishCompanyStep(user: ReturnType<typeof userEvent.setup>) {
  await heading('Tell us about your company');
  await user.click(await screen.findByRole('button', { name: 'Continue' }));
  await heading('Bring in your software data');
}

/** "Skip for now" ends setup, so step 3 is reached by loading the sample company. */
async function reachTeamStep(user: ReturnType<typeof userEvent.setup>) {
  await finishCompanyStep(user);
  await user.click(screen.getByRole('button', { name: 'Use sample data' }));
  await heading('Invite the people who approve changes');
}

/** The server's progress for a company that reached step 4 without bringing in any data. */
const atResultsWithoutData = {
  currentStep: 4,
  completed: [1, 2, 3],
  finishedAt: null,
  dataSource: null,
  invitesSent: 0,
  checklist: [],
};

describe('Onboarding wizard', () => {
  afterEach(() => vi.restoreAllMocks());

  it('step 1 shows the board, checks the name, saves and resumes on step 2', async () => {
    const success = vi.spyOn(toast, 'success');
    const { user, router, unmount } = await openWizard();

    await heading('Tell us about your company');
    expect(
      screen.getByText('This sets how money and dates appear for everyone in your company.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('0% done · about 8 min left')[0]).toBeInTheDocument();
    expect(steps().getByText('Company').closest('[aria-current="step"]')).not.toBeNull();

    const name = await screen.findByLabelText('Company name');
    expect(name).toHaveValue('Acme Corp');
    expect(screen.getByLabelText('Currency')).toHaveDisplayValue('Indian rupee (₹)');
    expect(screen.getByLabelText('Time zone')).toHaveDisplayValue('India (GMT+5:30)');
    expect(screen.getByLabelText('Financial year starts in')).toHaveDisplayValue('April');
    expect(screen.getByRole('radio', { name: 'Indigo' })).toBeChecked();

    await user.clear(name);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Enter your company name')).toBeInTheDocument();
    expect(name).toHaveAccessibleDescription('Enter your company name');

    await user.type(name, 'Acme Corporation');
    await user.click(screen.getByRole('radio', { name: 'Teal' }));
    await user.selectOptions(screen.getByLabelText('Financial year starts in'), 'January');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    await heading('Bring in your software data');
    expect(success).toHaveBeenCalledWith('Company details saved');
    expect(router.state.location.search).toBe('?step=2');
    expect(screen.getAllByText('25% done · about 6 min left')[0]).toBeInTheDocument();
    expect(steps().getByRole('button', { name: /^Company ?\(done\)/ })).toBeInTheDocument();

    // A fresh visit picks up on step 2, with step 1's answers kept
    unmount();
    const again = renderRoute('/onboarding');
    await heading('Bring in your software data');
    expect(screen.getAllByText('Acme Corporation')[0]).toBeInTheDocument();
    await user.click(steps().getByRole('button', { name: /^Company ?\(done\)/ }));
    await heading('Tell us about your company');
    expect(await screen.findByLabelText('Company name')).toHaveValue('Acme Corporation');
    expect(screen.getByRole('radio', { name: 'Teal' })).toBeChecked();
    expect(screen.getByLabelText('Financial year starts in')).toHaveDisplayValue('January');
    again.unmount();
  });

  it('step 1 rejects a 3 MB JPG logo and uploads a PNG', async () => {
    const { user } = await openWizard();
    await heading('Tell us about your company');
    const input = await screen.findByTestId('logo-input');

    await user.upload(
      input,
      new File([new Uint8Array(3 * 1024 * 1024)], 'logo.jpg', { type: 'image/jpeg' }),
    );
    expect(screen.getByText('Use a PNG, JPG or WebP file up to 1 MB')).toBeInTheDocument();

    await user.upload(input, new File([new Uint8Array(200)], 'logo.png', { type: 'image/png' }));
    expect(await screen.findByRole('img', { name: 'Acme Corp logo' })).toBeInTheDocument();
    expect(screen.queryByText('Use a PNG, JPG or WebP file up to 1 MB')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(await screen.findByRole('button', { name: 'Upload logo' })).toBeInTheDocument();
  });

  it('step 2 checks the file, blocks row 7 until skipped, then adds 85 subscriptions', async () => {
    const success = vi.spyOn(toast, 'success');
    const { user } = await openWizard();
    await finishCompanyStep(user);

    for (const title of [
      'Subscriptions',
      'Procurement records',
      'Employees',
      'Usage',
      'Invoices',
    ]) {
      expect(
        screen.getByRole('button', { name: `Download ${title} template` }),
      ).toBeInTheDocument();
    }

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(
      screen.getByText(
        'Upload your subscriptions file, connect a system or use sample data. You can also skip for now.',
      ),
    ).toBeInTheDocument();

    const csv = new File([buildDemoSubscriptionsCsv()], 'subscriptions.csv', { type: 'text/csv' });
    await user.upload(screen.getByTestId('data-file-input'), csv);

    expect(
      await screen.findByRole('heading', { name: 'subscriptions.csv · 86 rows' }),
    ).toBeInTheDocument();
    expect(screen.getByText('85 ready')).toBeInTheDocument();
    expect(screen.getByText('· 1 needs a fix')).toBeInTheDocument();
    expect(
      screen.getAllByText(/31 February isn't a real date\. Fix it and upload again, or/)[0],
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(
      screen.getByText('Fix or skip the rows that need it, then continue.'),
    ).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Skip row 7' })[0]!);
    expect(screen.getByText('· 1 skipped')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    await heading('Invite the people who approve changes');
    expect(success).toHaveBeenCalledWith('85 subscriptions added');
  });

  it('step 2 explains files it cannot read', async () => {
    const { user } = await openWizard();
    await finishCompanyStep(user);
    const input = screen.getByTestId('data-file-input');

    await user.upload(input, new File(['x'], 'notes.pdf', { type: 'application/pdf' }));
    expect(screen.getByText('Use a .csv or .xlsx file')).toBeInTheDocument();

    await user.upload(input, new File(['app,seats\nSlack,4'], 'subs.csv', { type: 'text/csv' }));
    expect(
      await screen.findByText(
        'This file is missing renewal_date. Start from the Subscriptions template.',
      ),
    ).toBeInTheDocument();
  });

  it('sample data → invite → results with the board numbers and top ideas → Savings ideas', async () => {
    const success = vi.spyOn(toast, 'success');
    const { user, router } = await openWizard();
    await finishCompanyStep(user);

    await user.click(screen.getByRole('button', { name: 'Use sample data' }));
    await heading('Invite the people who approve changes');
    expect(success).toHaveBeenCalledWith('Sample company loaded');
    expect(screen.getAllByText('50% done · about 4 min left')[0]).toBeInTheDocument();

    await user.type(
      screen.getByRole('textbox', { name: 'Email for person 1' }),
      'kavya@acme.example',
    );
    await user.click(screen.getByRole('button', { name: 'Send invites and continue' }));
    await heading("Here's what we found");
    expect(screen.getAllByText('75% done · about 2 min left')[0]).toBeInTheDocument();

    const subtitle = await screen.findByText(/^We checked/);
    expect(subtitle).toHaveTextContent('We checked 86 apps and 4,180 seats.');
    expect(screen.getByText('You could save every year')).toBeInTheDocument();
    expect(screen.getByText('₹38.6 L', { selector: '.sr-only' })).toBeInTheDocument();
    expect(
      screen.getByText("That's 13.6% of your ₹2.84 Cr software spend, across 24 changes."),
    ).toBeInTheDocument();
    expect(screen.getByText('412 seats · ₹14.2 L')).toBeInTheDocument();
    expect(screen.getByText('5 overlaps · ₹8.9 L')).toBeInTheDocument();
    expect(screen.getByText('120 seats · ₹5.7 L')).toBeInTheDocument();

    // The three biggest ideas, each with its yearly saving
    const top = within(
      (await screen.findByRole('heading', { name: 'Your top savings ideas' })).closest('section')!,
    );
    const ideas = await top.findAllByRole('listitem');
    expect(ideas).toHaveLength(3);
    for (const idea of ideas) expect(idea).toHaveTextContent(/₹.+ a year$/);

    await user.click(screen.getByRole('button', { name: 'See all savings ideas' }));
    expect(await screen.findByRole('heading', { name: 'Savings ideas' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/m/acme-corp/savings-ideas');

    // Setup is finished: /onboarding now goes to the overview
    await router.navigate('/onboarding');
    expect(
      await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)/ }),
    ).toBeInTheDocument();
  });

  it('step 3 checks emails, adds and removes rows, keeps them on Back, and sends', async () => {
    const success = vi.spyOn(toast, 'success');
    const { user } = await openWizard();
    await reachTeamStep(user);

    const email = (n: number) => screen.getByRole('textbox', { name: `Email for person ${n}` });
    expect(email(1)).toHaveAttribute('placeholder', 'kavya@acme-corp.example');
    expect(screen.getByRole('combobox', { name: 'Role for person 1' })).toHaveDisplayValue(
      'Finance',
    );
    expect(screen.getByRole('combobox', { name: 'Role for person 2' })).toHaveDisplayValue(
      'Procurement',
    );
    expect(screen.getByRole('combobox', { name: 'Role for person 3' })).toHaveDisplayValue(
      'App owner',
    );
    expect(screen.getByText('Final approval; updates the contract.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove row/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Send invites and continue' }));
    expect(await screen.findByText('Add at least one email, or skip for now')).toBeInTheDocument();

    await user.type(email(1), 'kavya@acme.example');
    await user.type(email(2), 'KAVYA@acme.example');
    await user.type(email(3), 'setup@consultant.app');
    await user.click(screen.getByRole('button', { name: 'Add another person' }));
    expect(email(4)).toHaveFocus();
    await user.type(email(4), 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Send invites and continue' }));

    expect(await screen.findByText("You've already added this email")).toBeInTheDocument();
    expect(screen.getByText("That's you; you're already the owner")).toBeInTheDocument();
    expect(email(4)).toHaveAccessibleDescription('Enter a valid email');

    await user.click(screen.getByRole('button', { name: 'Remove row 4' }));
    await user.clear(email(2));
    await user.type(email(2), 'priya@acme.example');
    await user.clear(email(3));

    // Back and forward keeps what was typed
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await heading('Bring in your software data');
    await user.click(steps().getByRole('button', { name: /^Team/ }));
    await heading('Invite the people who approve changes');
    expect(email(1)).toHaveValue('kavya@acme.example');
    expect(email(2)).toHaveValue('priya@acme.example');

    await user.click(screen.getByRole('button', { name: 'Send invites and continue' }));
    await heading("Here's what we found");
    expect(success).toHaveBeenCalledWith('Invites sent to 2 people');
  });

  it('results without data: "Bring in your data" goes back to step 2', async () => {
    server.use(http.get('/api/onboarding', () => HttpResponse.json(atResultsWithoutData)));
    const { user } = await openWizard();
    await heading("Here's what we found");
    expect(
      await screen.findByRole('heading', { name: 'Add your software data to see savings' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Bring in your data' }));
    await heading('Bring in your software data');
  });

  it('Skip for now ends setup and lands on Overview, whose checklist shows what is left', async () => {
    const success = vi.spyOn(toast, 'success');
    const skipped: unknown[] = [];
    server.events.on('request:start', async ({ request }) => {
      if (request.method === 'POST' && new URL(request.url).pathname === '/api/onboarding/skip') {
        skipped.push(await request.clone().json());
      }
    });
    const { user, router } = await openWizard();
    await finishCompanyStep(user);

    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(
      await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)/ }),
    ).toBeInTheDocument();
    server.events.removeAllListeners();
    expect(skipped).toEqual([{}]);
    expect(router.state.location.pathname).toBe('/m/acme-corp/overview');
    expect(success).toHaveBeenCalledWith('You can finish setup from Overview');

    // The checklist is the server's, so the details just saved (no logo yet) and the empty data still show as to-do
    const started = within(await screen.findByRole('region', { name: 'Getting started' }));
    expect(
      await started.findByRole('link', { name: 'Bring in your software data' }),
    ).toHaveAttribute('href', '/m/acme-corp/integrations');
    expect(started.getByRole('link', { name: 'Set who approves changes' })).toHaveAttribute(
      'href',
      '/m/acme-corp/settings?tab=approvals',
    );
    expect(started.getByText('0 of 5')).toBeInTheDocument();
  });

  it('step 2 connects Keka and counts it as the company data', async () => {
    const success = vi.spyOn(toast, 'success');
    const { user } = await openWizard();
    await finishCompanyStep(user);

    const card = within(screen.getByRole('region', { name: 'Connect systems' }));
    expect(
      await card.findByRole('button', { name: 'Connect Google Workspace' }),
    ).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'Connect Microsoft 365' })).toBeInTheDocument();
    await user.click(card.getByRole('button', { name: 'Connect Keka HR' }));

    expect(await card.findByText('Connected: Keka HR')).toBeInTheDocument();
    expect(success).toHaveBeenCalledWith('Keka HR is connected');
    expect(card.queryByRole('button', { name: 'Connect Keka HR' })).not.toBeInTheDocument();

    // With a system connected, Continue moves on without a file
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await heading('Invite the people who approve changes');
  });

  it('back from a sign-in page, the wizard says so once and tidies the address', async () => {
    const success = vi.spyOn(toast, 'success');
    const failed = vi.spyOn(toast, 'error');
    const { router, unmount } = await openWizard(
      'setup@consultant.app',
      '/onboarding?connected=google_workspace',
    );
    await heading('Tell us about your company');
    await vi.waitFor(() => expect(success).toHaveBeenCalledWith('Your system is connected'));
    await vi.waitFor(() => expect(router.state.location.search).toBe(''));
    expect(success).toHaveBeenCalledTimes(1);
    unmount();

    const again = renderRoute('/onboarding?error=access_denied');
    await heading('Tell us about your company');
    await vi.waitFor(() => expect(failed).toHaveBeenCalledWith('Connecting was cancelled.'));
    await vi.waitFor(() => expect(again.router.state.location.search).toBe(''));
  });

  it('a step not reached yet opens the furthest step instead', async () => {
    const { router } = await openWizard('setup@consultant.app', '/onboarding?step=4');
    await heading('Tell us about your company');
    expect(router.state.location.search).toBe('?step=4');
    expect(screen.queryByRole('heading', { name: "Here's what we found" })).not.toBeInTheDocument();
  });

  it('a company that is already set up goes to its overview', async () => {
    const { router } = await openWizard('dev@consultant.app');
    expect(
      await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening)/ }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/m/acme/overview');
  });

  it('roles that cannot set up see a short note instead of the form', async () => {
    await signInAs('multi@consultant.app');
    session.setCompany('c_zenith');
    renderRoute('/onboarding');
    expect(
      await screen.findByRole('heading', { name: 'Zenith Foods is still being set up' }),
    ).toBeInTheDocument();
    expect(screen.getByText("Your admin will let you know when it's ready.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to overview' })).toHaveAttribute(
      'href',
      '/m/zenith/overview',
    );
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('someone with no company is offered to add one', async () => {
    await signInAs('new@consultant.app');
    renderRoute('/onboarding');
    expect(
      await screen.findByRole('heading', { name: "You're not part of a company yet" }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a new company' })).toHaveAttribute(
      'href',
      '/companies/new',
    );
  });
});
