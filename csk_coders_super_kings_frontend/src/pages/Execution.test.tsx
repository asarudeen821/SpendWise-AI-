import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import { afterAll, beforeAll, vi } from 'vitest';
import type { Role } from '@/api/auth';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

/*
 * jsdom's FormData and File can't be sent through Node's fetch, so uploads would never reach the
 * mock server. Use Node's own classes in this file, as a browser would (same as Contracts.test).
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

const dev = mockAccounts['dev@consultant.app']!;

function signInAs(role: Role) {
  session.signIn({
    accessToken: 't',
    user: dev.user,
    memberships: [{ ...dev.memberships[0]!, role }],
  });
}

async function open(role: Role = 'ADMIN', path = '/m/acme/execution') {
  signInAs(role);
  const view = renderRoute(path);
  await screen.findByRole('heading', { name: 'Execution', level: 1 });
  await screen.findByRole('region', { name: 'Savings by stage' });
  return view;
}

const panel = (code: string) => screen.findByRole('region', { name: `Task ${code}` });
const chips = () => screen.getByRole('group', { name: 'Show tasks' });
const tiles = () => within(screen.getByRole('region', { name: 'Savings by stage' }));

/** Phones: no matchMedia match, so cards and the drawer. */
function asPhone() {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

describe('Execution: the board', () => {
  it('shows the four stage tiles with the board numbers', async () => {
    await open();
    expect(tiles().getByText('₹38.6 L')).toBeInTheDocument();
    expect(tiles().getByText('₹11.1 L')).toBeInTheDocument();
    expect(tiles().getByText('₹5.7 L')).toBeInTheDocument();
    expect(tiles().getByText('₹4.8 L')).toBeInTheDocument();
    expect(tiles().getByText('24 ideas found by SpendWise')).toBeInTheDocument();
    expect(tiles().getByText('7 changes approved and turned into tasks')).toBeInTheDocument();
    expect(
      tiles().getByText('Change made at the vendor. Not yet proven on a bill.'),
    ).toBeInTheDocument();
    expect(
      tiles().getByText('Checked and backed by an invoice or credit note.'),
    ).toBeInTheDocument();
  });

  it('shows the 5 chips with their counts, and a chip filters the tasks', async () => {
    const user = userEvent.setup();
    const { router } = await open();
    const names = within(chips())
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(names).toEqual([
      'All · 7',
      'To do and in progress · 2',
      'Waiting to verify · 1',
      'Realised · 3',
      'Failed · 1',
    ]);
    expect(within(chips()).getByRole('button', { name: 'All · 7' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(8); // header + 7

    await user.click(within(chips()).getByRole('button', { name: 'Failed · 1' }));
    await waitFor(() => expect(router.state.location.search).toBe('?status=failed'));
    await waitFor(() =>
      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2),
    );
    expect(within(screen.getByRole('table')).getByText('EXE-305')).toBeInTheDocument();
    expect(within(chips()).getByRole('button', { name: 'Failed · 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

describe('Execution: a task', () => {
  it("opens the task waiting to verify first, and a row opens that task's panel with its steps", async () => {
    const user = userEvent.setup();
    await open();
    const first = await panel('EXE-308');
    expect(
      within(first).getByRole('heading', { name: 'Give 6 idle Figma seats to Product' }),
    ).toBeInTheDocument();
    expect(within(first).getByText('Waiting to verify')).toBeInTheDocument();

    await user.click(screen.getByText('Remove 64 leaver seats (October batch)'));
    const task = await panel('EXE-311');
    expect(within(task).getByText('EXE-311 · APR-1019')).toBeInTheDocument();
    const steps = await within(task).findByRole('list', { name: 'Steps' });
    expect(within(steps).getByText('Task created')).toBeInTheDocument();
    expect(within(steps).getByText('Seats removed')).toBeInTheDocument();
    expect(within(steps).getByText('Verify')).toBeInTheDocument();
    expect(within(task).getByRole('button', { name: 'Mark as done' })).toBeInTheDocument();
  });

  it('Start moves a task to in progress, with a toast', async () => {
    const user = userEvent.setup();
    render(<Toaster />);
    await open();
    await user.click(screen.getByRole('button', { name: 'Start: EXE-302' }));
    expect(await screen.findByText('Started EXE-302')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'See steps: EXE-302' })).toBeInTheDocument();
  });

  it('verify stays blocked until both checks are ticked and proof is attached; then "Mark as realised" shows a toast', async () => {
    const user = userEvent.setup();
    render(<Toaster />);
    await open();
    const task = await panel('EXE-308');
    const markRealised = await within(task).findByRole('button', { name: 'Mark as realised' });
    expect(markRealised).toBeDisabled();
    expect(
      within(task).getByText('Tick both checks and attach proof to continue.'),
    ).toBeInTheDocument();

    await user.click(
      within(task).getByRole('checkbox', { name: 'Vendor shows the new seat count' }),
    );
    await user.click(
      within(task).getByRole('checkbox', { name: 'Licence records in SpendWise match' }),
    );
    // Both checks, still no proof
    expect(markRealised).toBeDisabled();

    await user.upload(
      within(task).getByLabelText('Choose a proof file'),
      new File(['%PDF-1.4'], 'figma-credit-note.pdf', { type: 'application/pdf' }),
    );
    expect(await screen.findByText('Proof attached')).toBeInTheDocument();
    expect(
      await within(task).findByRole('link', { name: 'figma-credit-note.pdf' }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(within(task).getByRole('button', { name: 'Mark as realised' })).toBeEnabled(),
    );
    expect(
      within(task).queryByText('Tick both checks and attach proof to continue.'),
    ).not.toBeInTheDocument();

    await user.click(within(task).getByRole('button', { name: 'Mark as realised' }));
    expect(
      await screen.findByText(
        '₹90,000 a year now counts as realised. In total ₹5.7 L is realised.',
      ),
    ).toBeInTheDocument();
    // The tiles and chips move with it
    expect(
      await within(chips()).findByRole('button', { name: 'Realised · 4' }),
    ).toBeInTheDocument();
    expect(
      within(chips()).getByRole('button', { name: 'Waiting to verify · 0' }),
    ).toBeInTheDocument();
  });

  it('a proof that is not a PDF, PNG or JPG is refused before it is sent', async () => {
    const user = userEvent.setup({ applyAccept: false });
    await open();
    const task = await panel('EXE-308');
    // Let the wrong file through the picker, as a person could by choosing "All files"
    await user.upload(
      await within(task).findByLabelText('Choose a proof file'),
      new File(['x'], 'notes.docx', { type: 'application/msword' }),
    );
    expect(await within(task).findByRole('alert')).toHaveTextContent(
      'The proof must be a PDF, PNG or JPG',
    );
    expect(within(task).getByRole('button', { name: 'Mark as realised' })).toBeDisabled();
  });

  it("a failed task shows the vendor's error, and 'Try again' sends it back to the vendor", async () => {
    const user = userEvent.setup();
    render(<Toaster />);
    await open();
    await user.click(screen.getByRole('button', { name: 'Fix: EXE-305' }));
    const task = await panel('EXE-305');
    const why = await within(task).findByRole('alert');
    expect(why).toHaveTextContent('Zoom refused the change');
    expect(why).toHaveTextContent('Vendor error 3412');
    expect(within(task).getByText('Failed tasks never count towards savings.')).toBeInTheDocument();

    await user.click(within(task).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Trying EXE-305 again')).toBeInTheDocument();
    expect(await within(task).findByText('To do')).toBeInTheDocument();
    expect(await within(chips()).findByRole('button', { name: 'Failed · 0' })).toBeInTheDocument();
  });

  it('a failed task can be given to a member of the company (the member picker)', async () => {
    const user = userEvent.setup();
    render(<Toaster />);
    await open();
    await user.click(screen.getByRole('button', { name: 'Fix: EXE-305' }));
    const task = await panel('EXE-305');
    const give = await within(task).findByRole('button', { name: 'Give it to a person' });
    expect(give).toHaveAttribute('aria-expanded', 'false');
    await user.click(give);
    expect(give).toHaveAttribute('aria-expanded', 'true');

    const picker = within(task).getByRole('combobox', { name: 'Who should do it?' });
    await within(picker).findByRole('option', { name: 'Priya N.' });
    expect(
      within(picker)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Choose a person', 'Meera S.', 'Priya N.', 'Kavya L.', 'Dev V.']);
    const confirm = within(task).getByRole('button', { name: 'Give it to them' });
    expect(confirm).toBeDisabled();

    await user.selectOptions(picker, 'Priya N.');
    await user.click(confirm);
    expect(await screen.findByText('EXE-305 is now with Priya N.')).toBeInTheDocument();
    const row = (await screen.findAllByText('EXE-305'))
      .find((el) => el.closest('tr'))!
      .closest('tr')!;
    await waitFor(() => expect(row).toHaveTextContent('Manual'));
    expect(row).toHaveTextContent('Priya N.');
    expect(row).toHaveTextContent('To do');
  });

  it('Do it myself gives a failed task to the signed-in person', async () => {
    const user = userEvent.setup();
    render(<Toaster />);
    await open();
    await user.click(screen.getByRole('button', { name: 'Fix: EXE-305' }));
    const task = await panel('EXE-305');
    await user.click(await within(task).findByRole('button', { name: 'Do it myself' }));
    expect(await screen.findByText('EXE-305 is now with you')).toBeInTheDocument();
    const row = (await screen.findAllByText('EXE-305'))
      .find((el) => el.closest('tr'))!
      .closest('tr')!;
    await waitFor(() => expect(row).toHaveTextContent('Manual'));
    expect(row).toHaveTextContent('Dev V.');
  });
});

describe('Execution: each role', () => {
  it('a viewer sees the work but cannot start, attach proof, verify or fix', async () => {
    const user = userEvent.setup();
    await open('VIEWER');
    expect(screen.getByRole('button', { name: 'See steps: EXE-302' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Start:/ })).not.toBeInTheDocument();

    const waiting = await panel('EXE-308');
    await within(waiting).findByText('Check before counting the saving');
    expect(
      within(waiting).queryByRole('button', { name: 'Mark as realised' }),
    ).not.toBeInTheDocument();
    expect(within(waiting).queryByRole('button', { name: /Attach/ })).not.toBeInTheDocument();
    expect(
      within(waiting).getByText(
        'Finance, an owner or an admin marks it as realised once the checks are done and proof is attached.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Fix: EXE-305' }));
    const failed = await panel('EXE-305');
    await within(failed).findByRole('alert');
    expect(within(failed).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(
      within(failed).queryByRole('button', { name: 'Give it to a person' }),
    ).not.toBeInTheDocument();
    expect(within(failed).queryByRole('button', { name: 'Do it myself' })).not.toBeInTheDocument();
    expect(
      within(failed).getByText(
        'Procurement, an owner or an admin can try this again or give it to a person.',
      ),
    ).toBeInTheDocument();
  });

  it('finance can attach proof and verify, but not fix a failed task', async () => {
    const user = userEvent.setup();
    await open('FINANCE');
    const waiting = await panel('EXE-308');
    expect(
      await within(waiting).findByRole('button', { name: 'Mark as realised' }),
    ).toBeInTheDocument();
    expect(within(waiting).getByRole('button', { name: 'Attach proof' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fix: EXE-305' }));
    const failed = await panel('EXE-305');
    await within(failed).findByRole('alert');
    expect(within(failed).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('procurement can fix a failed task, but not mark a saving as realised', async () => {
    const user = userEvent.setup();
    await open('PROCUREMENT');
    const waiting = await panel('EXE-308');
    await within(waiting).findByText('Check before counting the saving');
    expect(
      within(waiting).queryByRole('button', { name: 'Mark as realised' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fix: EXE-305' }));
    const failed = await panel('EXE-305');
    expect(await within(failed).findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(within(failed).getByRole('button', { name: 'Give it to a person' })).toBeInTheDocument();
  });
});

describe('Execution: each state', () => {
  it('shows skeletons while loading', async () => {
    server.use(
      http.get('/api/execution/tasks', async () => {
        await delay('infinite');
      }),
    );
    signInAs('ADMIN');
    renderRoute('/m/acme/execution');
    expect(await screen.findByLabelText('Loading execution')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('region', { name: 'Savings by stage' })).not.toBeInTheDocument();
  });

  it('an error offers Try again, which recovers', async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(
      http.get('/api/execution/tasks', () =>
        fail
          ? HttpResponse.json({ error: { code: 'SERVER_ERROR', message: 'Down' } }, { status: 500 })
          : undefined,
      ),
    );
    signInAs('ADMIN');
    renderRoute('/m/acme/execution');
    expect(
      await screen.findByText("We couldn't load your execution tasks.", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('region', { name: 'Savings by stage' })).toBeInTheDocument();
  });

  it('with no tasks, says so and points to approvals', async () => {
    server.use(
      http.get('/api/execution/tasks', () =>
        HttpResponse.json({
          items: [],
          nextCursor: null,
          counts: { all: 0, open: 0, waiting: 0, realised: 0, failed: 0 },
        }),
      ),
    );
    await open();
    expect(await screen.findByText('No tasks yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to approvals' })).toHaveAttribute(
      'href',
      '/m/acme/approvals',
    );
  });

  it('an empty chip offers "Show all tasks"', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/execution/tasks', ({ request }) =>
        new URL(request.url).searchParams.get('status') === 'failed'
          ? HttpResponse.json({
              items: [],
              nextCursor: null,
              counts: { all: 7, open: 2, waiting: 1, realised: 4, failed: 0 },
            })
          : undefined,
      ),
    );
    const { router } = await open('ADMIN', '/m/acme/execution?status=failed');
    expect(await screen.findByText('No tasks here')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all tasks' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });
});

describe('Execution: phone layout', () => {
  it('shows cards, and a task opens in a drawer that Esc and × close', async () => {
    const restore = asPhone();
    try {
      const user = userEvent.setup();
      await open();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      // Nothing opens until a task is tapped
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Verify: EXE-308' })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Give 6 idle Figma seats to Product' }));
      const drawer = await screen.findByRole('dialog', { name: 'Task EXE-308' });
      expect(
        await within(drawer).findByRole('button', { name: 'Mark as realised' }),
      ).toBeInTheDocument();
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

      await user.click(screen.getByRole('button', { name: 'Fix: EXE-305' }));
      const failed = await screen.findByRole('dialog', { name: 'Task EXE-305' });
      await user.click(within(failed).getByRole('button', { name: 'Close task exe-305' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    } finally {
      restore();
    }
  });
});
