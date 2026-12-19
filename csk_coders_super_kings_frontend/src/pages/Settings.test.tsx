import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { Toaster, toast } from 'sonner';
import { afterEach, vi } from 'vitest';
import { session } from '@/lib/session';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

const DEV = 'dev@consultant.app'; // Admin in Acme Corp (whose only owner is Kavya Reddy)
const MULTI = 'multi@consultant.app'; // Finance in Zenith Foods, Viewer in Orbit Logistics

function signInAs(email: string) {
  const account = mockAccounts[email]!;
  session.signIn({
    accessToken: `mock-access.${btoa(email)}.1`,
    user: account.user,
    memberships: account.memberships,
  });
}

async function openSettings(path = '/m/acme/settings', email = DEV) {
  const user = userEvent.setup();
  signInAs(email);
  render(<Toaster />);
  const utils = renderRoute(path);
  await screen.findByRole('heading', { level: 1, name: 'Company settings' });
  return { user, ...utils };
}

const search = (router: { state: { location: { search: string } } }) =>
  new URLSearchParams(router.state.location.search);

/** Records the requests that reach a route, then lets the mock answer them. */
function spy(method: 'get' | 'post' | 'put', path: string) {
  const seen: { path: string; search: string; body: unknown }[] = [];
  server.use(
    http[method](path, async ({ request }) => {
      const url = new URL(request.url);
      const body =
        method === 'get'
          ? null
          : await request
              .clone()
              .json()
              .catch(() => null);
      seen.push({ path: url.pathname, search: url.search, body });
      return undefined;
    }),
  );
  return seen;
}

// Toasts live in one shared store, so one left open would show up in the next test.
afterEach(() => {
  toast.dismiss();
  vi.restoreAllMocks();
});

describe('Company settings', () => {
  it('owners and admins get every tab, kept in ?tab=', async () => {
    const { user, router } = await openSettings();
    const tabs = within(screen.getByRole('tablist', { name: 'Company settings' }));
    expect(tabs.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'General',
      'Members',
      'Departments & cost centres',
      'Approval chain',
      'Notifications',
      'Audit log',
      'Danger zone',
    ]);
    expect(await screen.findByLabelText('Company name')).toHaveValue('Acme Corp');

    await user.click(tabs.getByRole('tab', { name: 'Members' }));
    expect(search(router).get('tab')).toBe('members');
    expect(tabs.getByRole('tab', { name: 'Members' })).toHaveAttribute('aria-selected', 'true');
    // Arrow keys move between tabs
    await user.keyboard('{ArrowRight}');
    expect(search(router).get('tab')).toBe('departments');
  });

  it('members: last owner is locked; a role change can be undone', async () => {
    const { user } = await openSettings('/m/acme/settings?tab=members');
    expect(
      await screen.findByText("The last owner can't be removed. Make someone else an owner first."),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Kavya Reddy' })).not.toBeInTheDocument();
    // Admins can't hand out Owner
    const role = screen.getByRole('combobox', { name: 'Role for Priya Nair' });
    expect(within(role).queryByRole('option', { name: 'Owner' })).not.toBeInTheDocument();

    await user.selectOptions(role, 'ADMIN');
    expect(await screen.findByText('Priya Nair is now Admin')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Role for Priya Nair' })).toHaveValue('ADMIN'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Priya Nair is Finance again')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Role for Priya Nair' })).toHaveValue('FINANCE'),
    );
  });

  it('members: invites people, refusing someone already here', async () => {
    const { user } = await openSettings('/m/acme/settings?tab=members');
    await screen.findByText('Priya Nair');
    await user.click(screen.getByRole('button', { name: 'Invite people' }));
    const dialog = await screen.findByRole('dialog', { name: 'Invite people' });

    const emails = within(dialog).getByLabelText('Emails');
    await user.type(emails, 'new.one@acme.example, priya@acme.example');
    await user.click(within(dialog).getByRole('button', { name: 'Send 2 invites' }));
    expect(
      await within(dialog).findByText('priya@acme.example is already in this company'),
    ).toBeInTheDocument();

    await user.clear(emails);
    await user.type(emails, 'new.one@acme.example');
    await user.selectOptions(within(dialog).getByLabelText('Role'), 'FINANCE');
    await user.click(within(dialog).getByRole('button', { name: 'Send invite' }));
    expect(await screen.findByText('Invite sent to new.one@acme.example')).toBeInTheDocument();
    expect(await screen.findByText('new.one@acme.example')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Resend invite to new.one@acme.example' }),
    ).toBeInTheDocument();
  });

  it('members: an invite older than 7 days shows as expired', async () => {
    await openSettings('/m/acme/settings?tab=members');
    expect(await screen.findByText('Invite expired. Resend it.')).toBeInTheDocument();
  });

  it('members: Resend calls POST /invites/:id/resend with the invite id', async () => {
    const resends = spy('post', '/api/invites/:id/resend');
    const old = spy('post', '/api/members/:id/resend');
    const lists: string[] = [];
    server.use(
      http.get('/api/members', async ({ request }) => {
        lists.push(request.url);
        return undefined;
      }),
    );
    const { user } = await openSettings('/m/acme/settings?tab=members');
    await user.click(
      await screen.findByRole('button', { name: 'Resend invite to neha@acme.example' }),
    );
    expect(await screen.findByText('Invite sent again to neha@acme.example')).toBeInTheDocument();
    expect(resends).toHaveLength(1);
    expect(resends[0]!.path).toMatch(new RegExp('^/api/invites/[^/]+/resend$'));
    expect(old).toHaveLength(0);
    expect(lists.length).toBeGreaterThan(0);
    expect(screen.queryByText('Invite expired. Resend it.')).not.toBeInTheDocument();
  });

  it('departments: adds one, and Undo removes it again', async () => {
    const { user } = await openSettings('/m/acme/settings?tab=departments');
    expect(await screen.findByRole('rowheader', { name: 'Engineering' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add department' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add department' });
    await user.type(within(dialog).getByLabelText('Department'), 'Legal');
    await user.type(within(dialog).getByLabelText('Cost centre'), 'cc-1001');
    await user.click(within(dialog).getByRole('button', { name: 'Add department' }));
    expect(
      await within(dialog).findByText('Another department already uses this cost centre'),
    ).toBeInTheDocument();

    await user.clear(within(dialog).getByLabelText('Cost centre'));
    await user.type(within(dialog).getByLabelText('Cost centre'), 'cc-2001');
    await user.click(within(dialog).getByRole('button', { name: 'Add department' }));
    expect(await screen.findByRole('rowheader', { name: 'Legal' })).toBeInTheDocument();
    expect(screen.getByText('CC-2001')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(screen.queryByRole('rowheader', { name: 'Legal' })).not.toBeInTheDocument(),
    );
  });

  it('approval chain: the preview follows the switches', async () => {
    const { user } = await openSettings('/m/acme/settings?tab=approvals');
    const preview = await screen.findByRole('list', {
      name: 'Preview: Raised, then App owner, then Finance, then Applied',
    });
    expect(preview).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Procurement' }));
    expect(
      screen.getByRole('list', {
        name: 'Preview: Raised, then App owner, then Finance, then Procurement, then Applied',
      }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Procurement now approves changes')).toBeInTheDocument();
  });

  it('notifications: saves the choice straight away as { mode }, and Undo puts it back', async () => {
    const puts = spy('put', '/api/merchant/notification-policy');
    const { user } = await openSettings('/m/acme/settings?tab=notifications');
    expect(await screen.findByRole('radio', { name: /Instant/ })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: /Daily summary at 9 am/ }));
    expect(await screen.findByText('Notifications: Daily summary at 9 am')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Daily summary at 9 am/ })).toBeChecked();
    expect(puts.map((p) => p.body)).toEqual([{ mode: 'DAILY_9AM' }]);

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Back to Instant')).toBeInTheDocument();
    expect(puts.map((p) => p.body)).toEqual([{ mode: 'DAILY_9AM' }, { mode: 'INSTANT' }]);
    expect(screen.getByRole('radio', { name: /Instant/ })).toBeChecked();
  });

  it('audit log: Download CSV asks for /audit/export.csv with the chosen type', async () => {
    const exports = spy('get', '/api/audit/export.csv');
    const createObjectURL = vi.fn(() => 'blob:audit');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const { user } = await openSettings('/m/acme/settings?tab=audit&type=sign-ins');
    await user.click(await screen.findByRole('button', { name: 'Download CSV' }));
    expect(await screen.findByText('Audit log downloaded')).toBeInTheDocument();
    expect(exports).toEqual([
      { path: '/api/audit/export.csv', search: '?type=SIGN_IN', body: null },
    ]);
    expect(createObjectURL).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'All' }));
    await user.click(screen.getByRole('button', { name: 'Download CSV' }));
    await waitFor(() => expect(exports).toHaveLength(2));
    expect(exports[1]!.search).toBe('');
    vi.unstubAllGlobals();
  });

  it('audit log: read-only note, filter chips kept in ?type=', async () => {
    const { user, router } = await openSettings('/m/acme/settings?tab=audit');
    expect(await screen.findByText("Entries can't be edited or deleted.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download CSV' })).toBeInTheDocument();
    await screen.findAllByRole('row');

    await user.click(screen.getByRole('button', { name: 'Sign-ins' }));
    expect(search(router).get('type')).toBe('sign-ins');
    expect(screen.getByRole('button', { name: 'Sign-ins' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await waitFor(() => {
      const types = screen.getAllByRole('row').slice(1);
      expect(types.length).toBeGreaterThan(0);
      types.forEach((row) => expect(row).toHaveTextContent('Sign-in'));
    });
  });

  it('danger zone: Remove only after typing the exact name, then back to the company list', async () => {
    const { user, router } = await openSettings('/m/nova/settings?tab=danger');
    await user.click(await screen.findByRole('button', { name: 'Remove company' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Nova Retail?' });
    const confirm = within(dialog).getByRole('button', { name: 'Remove company' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Type Nova Retail to confirm'), 'nova retail');
    expect(confirm).toBeDisabled();
    await user.clear(within(dialog).getByLabelText('Type Nova Retail to confirm'));
    await user.type(within(dialog).getByLabelText('Type Nova Retail to confirm'), 'Nova Retail');
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(await screen.findByText('Nova Retail is removed')).toBeInTheDocument();
    // Back to the company list, which opens Acme straight away: it is the only company left
    await waitFor(() => expect(router.state.location.pathname).toBe('/m/acme/overview'));
    expect(session.get().memberships.some((m) => m.slug === 'nova')).toBe(false);
  });

  it('asks before leaving General with unsaved changes', async () => {
    const { user, router } = await openSettings();
    const name = await screen.findByLabelText('Company name');
    await user.clear(name);
    await user.type(name, 'Acme Group');
    await user.click(screen.getByRole('tab', { name: 'Members' }));

    const ask = await screen.findByRole('dialog', { name: 'Leave without saving?' });
    await user.click(within(ask).getByRole('button', { name: 'Cancel' }));
    expect(search(router).get('tab')).toBeNull();
    expect(screen.getByLabelText('Company name')).toHaveValue('Acme Group');

    await user.click(screen.getByRole('tab', { name: 'Members' }));
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Leave without saving?' })).getByRole(
        'button',
        { name: 'Leave without saving' },
      ),
    );
    await waitFor(() => expect(search(router).get('tab')).toBe('members'));
  });

  it('saving General renames the company in the sidebar at once, with Undo', async () => {
    const { user } = await openSettings();
    const name = await screen.findByLabelText('Company name');
    await user.clear(name);
    await user.type(name, 'Acme Group');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Company details saved')).toBeInTheDocument();
    await waitFor(() =>
      expect(session.get().memberships.find((m) => m.slug === 'acme')?.name).toBe('Acme Group'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(session.get().memberships.find((m) => m.slug === 'acme')?.name).toBe('Acme Corp'),
    );
  });

  it('finance sees General read only and the audit log; a viewer only General', async () => {
    await openSettings('/m/zenith/settings?tab=members', MULTI);
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual(['General', 'Audit log']);
    expect(
      await screen.findByText(
        'Only owners and admins can change these. Ask one of them if something is wrong.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });

  it('a viewer has no tabs and nothing to change', async () => {
    await openSettings('/m/orbit/settings?tab=danger', MULTI);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(await screen.findByText('Company name')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove company' })).not.toBeInTheDocument();
  });

  it('a role changed elsewhere is picked up when the server refuses', async () => {
    const { user } = await openSettings('/m/acme/settings?tab=members');
    await screen.findByText('Priya Nair');
    // Another owner makes Dev "Finance" meanwhile
    mockAccounts[DEV]!.memberships = mockAccounts[DEV]!.memberships.map((m) =>
      m.companyId === 'c_acme' ? { ...m, role: 'FINANCE' } : m,
    );
    await user.click(screen.getByRole('tab', { name: 'Approval chain' })); // refused: 403
    expect(await screen.findByText('Your role in Acme Corp is now Finance')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
        'General',
        'Audit log',
      ]),
    );
  });
});
