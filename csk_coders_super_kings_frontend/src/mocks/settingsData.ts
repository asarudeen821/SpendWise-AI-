import { delay, http, HttpResponse } from 'msw';
import type { Role } from '@/api/auth';
import type { Invite } from '@/api/invites';
import {
  AUDIT_TYPES,
  MEMBER_ROLES,
  NOTIFICATION_MODES,
  type ApprovalChain,
  type AuditEntry,
  type AuditType,
  type Department,
  type DepartmentInput,
  type Member,
  type MemberRole,
  type NotificationMode,
} from '@/api/settings';
import { toCsv } from '@/lib/csv';
import { env } from '@/lib/env';
import { INVITE_ROLE_VALUES } from '@/lib/onboardingOptions';
import { formatDateTime, MEMBER_ROLE_LABEL, notificationLabel } from '@/lib/settings';
import { COST_CENTRE_PATTERN } from '@/lib/validation/settings';
import { mockAccounts } from './data';

/*
 * Mock company settings: /api/members, /api/invites (POST, POST /:id/resend), /api/departments,
 * /api/approval-chain, /api/merchant/notification-policy, /api/audit (+ /export.csv), DELETE /api/merchant, plus a role check and an audit
 * entry in front of PATCH /api/merchant. Same URLs, shapes, rules and error codes the backend must
 * have: { error: { code, message, fields? } }. State is per company (X-Merchant-Id).
 * Acme has a single owner (Kavya), so the "last owner" rule shows for dev@consultant.app (an admin).
 */

interface MockMember {
  id: string;
  /** The sign-in account behind the row, if it is one of mockAccounts. */
  accountEmail: string | null;
  name: string | null;
  email: string;
  role: MemberRole;
  status: 'ACTIVE' | 'INVITED';
  lastActiveAt: string | null;
  invitedAt: string | null;
}

interface CompanySettingsState {
  members: MockMember[];
  departments: Department[];
  chain: ApprovalChain;
  /** merchants.notification_mode */
  mode: NotificationMode;
  audit: AuditEntry[];
}

const states = new Map<string, CompanySettingsState>();
let seq = 0;
const nextId = (prefix: string) => `${prefix}_${(++seq).toString(36)}_${Date.now().toString(36)}`;

export function resetSettingsMock() {
  states.clear();
  seq = 0;
}

const wait = () => delay(env.isTest ? 0 : 350);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const HOUR = 60;
const DAY = 24 * HOUR;
/** An invite link works for 7 days (the backend's INVITE_TTL_MS). */
const INVITE_DAYS = 7;

const apiError = (status: number, code: string, message: string, fields?: Record<string, string>) =>
  HttpResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status });
const validation = (fields: Record<string, string>) =>
  apiError(400, 'VALIDATION_ERROR', 'Validation failed', fields);

// ---- Seed -------------------------------------------------------------------------------------

interface SamplePerson {
  key: string;
  name: string;
  email: string;
  role: MemberRole;
  lastActive: number | null;
}

/** Acme's people from the backend seed (kavya / priya / meera @acme.example) and a few more. */
const ACME_PEOPLE: SamplePerson[] = [
  {
    key: 'kavya',
    name: 'Kavya Reddy',
    email: 'kavya@acme.example',
    role: 'OWNER',
    lastActive: 2 * HOUR,
  },
  {
    key: 'priya',
    name: 'Priya Nair',
    email: 'priya@acme.example',
    role: 'FINANCE',
    lastActive: DAY,
  },
  {
    key: 'meera',
    name: 'Meera Iyer',
    email: 'meera@acme.example',
    role: 'PROCUREMENT',
    lastActive: 3 * DAY,
  },
  {
    key: 'arjun',
    name: 'Arjun Das',
    email: 'arjun@acme.example',
    role: 'APP_OWNER',
    lastActive: 5 * HOUR,
  },
  {
    key: 'rahul',
    name: 'Rahul Verma',
    email: 'rahul@acme.example',
    role: 'VIEWER',
    lastActive: null,
  },
];

/** Every other set-up company gets one owner, so it never starts without one. */
const OWNERS: Record<string, { name: string; email: string }> = {
  c_nova: { name: 'Vikram Shah', email: 'vikram@nova.example' },
  c_zenith: { name: 'Anita Rao', email: 'anita@zenith.example' },
  c_orbit: { name: 'Suresh Menon', email: 'suresh@orbit.example' },
};

function accountMembers(companyId: string): MockMember[] {
  const rows: MockMember[] = [];
  for (const [email, account] of Object.entries(mockAccounts)) {
    const m = account.memberships.find((x) => x.companyId === companyId);
    if (!m || m.role === 'PLATFORM_ADMIN') continue;
    rows.push({
      id: `mem_${companyId}_${account.user.id}`,
      accountEmail: email,
      name: account.user.name,
      email,
      role: m.role,
      status: 'ACTIVE',
      lastActiveAt: ago(email === 'dev@consultant.app' ? 0 : 6 * HOUR),
      invitedAt: null,
    });
  }
  return rows;
}

function seedMembers(companyId: string): MockMember[] {
  const rows = accountMembers(companyId);
  const sample = (p: SamplePerson): MockMember => ({
    id: `mem_${companyId}_${p.key}`,
    accountEmail: null,
    name: p.name,
    email: p.email,
    role: p.role,
    status: 'ACTIVE',
    lastActiveAt: p.lastActive === null ? null : ago(p.lastActive),
    invitedAt: p.lastActive === null ? ago(20 * DAY) : null,
  });
  if (companyId === 'c_acme') {
    rows.unshift(...ACME_PEOPLE.map(sample));
    rows.push({
      id: `inv_${companyId}_rohan`,
      accountEmail: null,
      name: null,
      email: 'rohan@acme.example',
      role: 'APP_OWNER',
      status: 'INVITED',
      lastActiveAt: null,
      invitedAt: ago(2 * DAY),
    });
    // Sent more than 7 days ago: shows as expired until resent
    rows.push({
      id: `inv_${companyId}_neha`,
      accountEmail: null,
      name: null,
      email: 'neha@acme.example',
      role: 'FINANCE',
      status: 'INVITED',
      lastActiveAt: null,
      invitedAt: ago(9 * DAY),
    });
  } else if (!rows.some((r) => r.role === 'OWNER') && OWNERS[companyId]) {
    const o = OWNERS[companyId];
    rows.unshift(sample({ key: 'owner', ...o, role: 'OWNER', lastActive: DAY }));
  }
  return rows;
}

function seedDepartments(companyId: string): Department[] {
  if (companyId !== 'c_acme') return []; // other companies show the empty state
  const head = (key: string) => {
    const p = ACME_PEOPLE.find((x) => x.key === key)!;
    return { headId: `mem_${companyId}_${key}`, headName: p.name };
  };
  const none = { headId: null, headName: null };
  return [
    {
      id: 'dep_eng',
      name: 'Engineering',
      costCentre: 'CC-1001',
      ...head('arjun'),
      people: 142,
      yearlySpendInr: 48_60_000,
    },
    {
      id: 'dep_sales',
      name: 'Sales',
      costCentre: 'CC-1002',
      ...head('kavya'),
      people: 64,
      yearlySpendInr: 21_40_000,
    },
    {
      id: 'dep_mkt',
      name: 'Marketing',
      costCentre: 'CC-1003',
      ...none,
      people: 28,
      yearlySpendInr: 12_75_000,
    },
    {
      id: 'dep_fin',
      name: 'Finance',
      costCentre: 'CC-1004',
      ...head('priya'),
      people: 18,
      yearlySpendInr: 6_40_000,
    },
    {
      id: 'dep_ops',
      name: 'Operations',
      costCentre: 'CC-1005',
      ...head('meera'),
      people: 36,
      yearlySpendInr: 9_20_000,
    },
  ];
}

function seedAudit(companyId: string, members: MockMember[]): AuditEntry[] {
  const person = (i: number) => {
    const active = members.filter((m) => m.status === 'ACTIVE' && m.name);
    const m = active[i % Math.max(active.length, 1)];
    return m ? { name: m.name!, email: m.email } : null;
  };
  const base: [number | null, string, string | null, AuditType, number][] = [
    [1, 'Approved a saving', 'Zoom: remove 12 unused seats', 'APPROVAL', 35],
    [null, 'Applied a change', 'Zoom: 12 seats removed', 'EXECUTION', 30],
    [0, 'Signed in', 'Chrome on Windows, Bengaluru', 'SIGN_IN', 95],
    [2, 'Approved a renewal', 'Slack Business+', 'APPROVAL', 5 * HOUR],
    [3, 'Raised a change', 'Figma: downgrade 4 editors', 'APPROVAL', 7 * HOUR],
    [0, 'Changed the approval chain', 'Procurement turned off', 'SETTINGS', 26 * HOUR],
    [null, 'Cancelled a subscription', 'Loom Business', 'EXECUTION', 30 * HOUR],
    [1, 'Signed in', 'Safari on macOS, Mumbai', 'SIGN_IN', 31 * HOUR],
    [0, 'Invited a person', 'rohan@acme.example as App owner', 'SETTINGS', 2 * DAY],
    [2, 'Rejected a saving', 'Salesforce: drop 3 licences', 'APPROVAL', 52 * HOUR],
    [null, 'Removed seats', 'Notion: 6 seats', 'EXECUTION', 3 * DAY],
    [3, 'Signed in', 'Edge on Windows, Chennai', 'SIGN_IN', 75 * HOUR],
    [0, 'Changed company details', 'Time zone: India (GMT+5:30)', 'SETTINGS', 6 * DAY],
    [null, 'Imported a file', 'subscriptions.csv: 48 rows', 'OTHER', 6 * DAY + HOUR],
  ];
  const entries: AuditEntry[] = base.map(([who, what, item, type, minutes], i) => ({
    id: `aud_${companyId}_${i}`,
    at: ago(minutes),
    who: who === null ? null : person(who),
    what,
    item,
    type,
  }));
  // Older sign-ins and approvals, so the log has more than one page
  for (let i = 0; i < 20; i += 1) {
    const signIn = i % 2 === 0;
    entries.push({
      id: `aud_${companyId}_old_${i}`,
      at: ago(7 * DAY + i * 9 * HOUR),
      who: person(i),
      what: signIn ? 'Signed in' : 'Approved a saving',
      item: signIn ? 'Chrome on macOS, Bengaluru' : `Seat clean-up #${100 + i}`,
      type: signIn ? 'SIGN_IN' : 'APPROVAL',
    });
  }
  return entries.sort((a, b) => b.at.localeCompare(a.at));
}

function stateFor(companyId: string): CompanySettingsState {
  let state = states.get(companyId);
  if (!state) {
    const members = seedMembers(companyId);
    state = {
      members,
      departments: seedDepartments(companyId),
      chain: { appOwner: true, finance: true, procurement: false },
      mode: 'INSTANT',
      audit: seedAudit(companyId, members),
    };
    states.set(companyId, state);
  }
  // Accounts that joined since (sign-up, accepted invites) show up too
  for (const row of accountMembers(companyId)) {
    if (!state.members.some((m) => m.email === row.email)) state.members.push(row);
  }
  return state;
}

// ---- Who is asking ----------------------------------------------------------------------------

interface Caller {
  email: string;
  name: string;
  companyId: string;
  role: Role;
}

function emailOf(request: Request): string | null {
  const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  const [prefix, encoded] = token.split('.');
  if (prefix !== 'mock-access' || !encoded) return null;
  try {
    const email = atob(encoded);
    return mockAccounts[email] ? email : null;
  } catch {
    return null;
  }
}

/** The signed-in member and their role here, or the 401/400/403 the API would send. */
function callerOf(request: Request, allowed: readonly Role[]): Caller | Response {
  const email = emailOf(request);
  if (!email) return apiError(401, 'UNAUTHORIZED', 'Not signed in');
  const companyId = request.headers.get('X-Merchant-Id');
  if (!companyId) return apiError(400, 'NO_COMPANY', 'Pick a company first');
  const membership = mockAccounts[email]!.memberships.find((m) => m.companyId === companyId);
  if (!membership) return apiError(403, 'FORBIDDEN', "You're not a member of this company");
  if (!allowed.includes(membership.role)) {
    return apiError(403, 'FORBIDDEN', "Your role can't do this");
  }
  return { email, name: mockAccounts[email]!.user.name, companyId, role: membership.role };
}

const EDITORS: readonly Role[] = ['OWNER', 'ADMIN'];
const AUDIT_READERS: readonly Role[] = ['OWNER', 'ADMIN', 'FINANCE'];

function record(state: CompanySettingsState, caller: Caller, what: string, item: string | null) {
  state.audit.unshift({
    id: nextId('aud'),
    at: new Date().toISOString(),
    who: { name: caller.name, email: caller.email },
    what,
    item,
    type: 'SETTINGS',
  });
}

const toMember = (m: MockMember, caller: Caller): Member => ({
  id: m.id,
  name: m.name,
  email: m.email,
  role: m.role,
  status: m.status,
  lastActiveAt: m.lastActiveAt,
  invitedAt: m.invitedAt,
  isYou: m.accountEmail === caller.email,
});

const activeOwners = (state: CompanySettingsState) =>
  state.members.filter((m) => m.role === 'OWNER' && m.status === 'ACTIVE').length;

/** Keeps the sign-in data in step, so the person sees their new role (or loses the company). */
function syncAccount(member: MockMember, companyId: string, role: MemberRole | null) {
  if (!member.accountEmail) return;
  const account = mockAccounts[member.accountEmail];
  if (!account) return;
  account.memberships =
    role === null
      ? account.memberships.filter((m) => m.companyId !== companyId)
      : account.memberships.map((m) => (m.companyId === companyId ? { ...m, role } : m));
}

const label = (m: MockMember) => m.name ?? m.email;

// ---- Handlers ---------------------------------------------------------------------------------

export const settingsHandlers = [
  // Members --------------------------------------------------------------------------------------
  http.get('/api/members', async ({ request }) => {
    await wait();
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const state = stateFor(caller.companyId);
    // You first, then owners, then by name; invites last
    const order = (m: MockMember) =>
      m.accountEmail === caller.email ? 0 : m.status === 'INVITED' ? 3 : m.role === 'OWNER' ? 1 : 2;
    const items = [...state.members]
      .sort((a, b) => order(a) - order(b) || label(a).localeCompare(label(b)))
      .map((m) => toMember(m, caller));
    return HttpResponse.json({ items });
  }),

  http.patch('/api/members/:id', async ({ request, params }) => {
    await wait();
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const state = stateFor(caller.companyId);
    const member = state.members.find((m) => m.id === params.id);
    if (!member) return apiError(404, 'NOT_FOUND', 'That person is no longer in this company');
    const { role } = (await request.json()) as { role?: unknown };
    if (!MEMBER_ROLES.includes(role as MemberRole)) return validation({ role: 'Choose a role' });
    const next = role as MemberRole;
    if (member.accountEmail === caller.email) {
      return apiError(
        422,
        'OWN_ROLE',
        "You can't change your own role. Ask another owner or admin.",
      );
    }
    if ((member.role === 'OWNER' || next === 'OWNER') && caller.role !== 'OWNER') {
      return apiError(
        403,
        'OWNER_ONLY',
        'Only an owner can make someone an owner or change an owner',
      );
    }
    if (
      member.role === 'OWNER' &&
      next !== 'OWNER' &&
      member.status === 'ACTIVE' &&
      activeOwners(state) === 1
    ) {
      return apiError(
        422,
        'LAST_OWNER',
        'The company needs at least one owner. Make someone else an owner first.',
      );
    }
    if (member.role !== next) {
      const from = member.role;
      member.role = next;
      syncAccount(member, caller.companyId, next);
      record(
        state,
        caller,
        'Changed a role',
        `${label(member)}: ${MEMBER_ROLE_LABEL[from]} to ${MEMBER_ROLE_LABEL[next]}`,
      );
    }
    return HttpResponse.json(toMember(member, caller));
  }),

  http.delete('/api/members/:id', async ({ request, params }) => {
    await wait();
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const state = stateFor(caller.companyId);
    const member = state.members.find((m) => m.id === params.id);
    if (!member) return apiError(404, 'NOT_FOUND', 'That person is no longer in this company');
    if (member.accountEmail === caller.email) {
      return apiError(422, 'USE_LEAVE', 'To leave this company, use Your profile');
    }
    if (member.role === 'OWNER' && caller.role !== 'OWNER') {
      return apiError(403, 'OWNER_ONLY', 'Only an owner can remove an owner');
    }
    if (member.role === 'OWNER' && member.status === 'ACTIVE' && activeOwners(state) === 1) {
      return apiError(
        422,
        'LAST_OWNER',
        "The last owner can't be removed. Make someone else an owner first.",
      );
    }
    state.members = state.members.filter((m) => m.id !== member.id);
    // A department they headed now has nobody
    for (const d of state.departments) {
      if (d.headId === member.id) Object.assign(d, { headId: null, headName: null });
    }
    syncAccount(member, caller.companyId, null);
    record(
      state,
      caller,
      member.status === 'INVITED' ? 'Cancelled an invite' : 'Removed a person',
      label(member),
    );
    return new HttpResponse(null, { status: 204 });
  }),

  // The backend's route: the id is the invite's (Member.id while INVITED); only pending invites
  http.post('/api/invites/:id/resend', async ({ request, params }) => {
    await wait();
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const state = stateFor(caller.companyId);
    const invite = state.members.find((m) => m.id === params.id && m.status === 'INVITED');
    if (!invite) return apiError(404, 'NOT_FOUND', 'Invite not found');
    if (invite.invitedAt && Date.now() - new Date(invite.invitedAt).getTime() < 60_000) {
      return apiError(429, 'RESENT_RECENTLY', 'This invite was just sent. Try again in a minute.');
    }
    invite.invitedAt = new Date().toISOString();
    record(state, caller, 'Resent an invite', invite.email);
    // services/settings.service.ts serializePendingInvite
    const expiresAt = new Date(Date.now() + INVITE_DAYS * DAY * 60_000).toISOString();
    return HttpResponse.json({
      ...toMember(invite, caller),
      kind: 'INVITE',
      userId: null,
      name: null,
      lastActiveAt: null,
      expiresAt,
      expired: false,
      isYou: false,
    });
  }),

  // Same contract as the setup wizard's step 3; also lists the invites under Members
  http.post('/api/invites', async ({ request }) => {
    await delay(env.isTest ? 0 : 700);
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const { invites = [] } = (await request.json()) as { invites?: Invite[] };
    if (!Array.isArray(invites) || invites.length === 0 || invites.length > 20) {
      return validation({ invites: 'Invite 1 to 20 people at a time' });
    }
    const state = stateFor(caller.companyId);
    const sent: Invite[] = [];
    const rejected: { email: string; reason: string }[] = [];
    for (const raw of invites) {
      const email = String(raw.email ?? '')
        .trim()
        .toLowerCase();
      const existing = state.members.find((m) => m.email.toLowerCase() === email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        rejected.push({ email, reason: 'Not a valid email' });
      else if (!INVITE_ROLE_VALUES.includes(raw.role))
        rejected.push({ email, reason: 'Choose Admin, App owner, Finance or Procurement' });
      else if (existing)
        rejected.push({
          email,
          reason: existing.status === 'INVITED' ? 'Already invited' : 'Already in this company',
        });
      else {
        state.members.push({
          id: nextId('inv'),
          accountEmail: null,
          name: null,
          email,
          role: raw.role,
          status: 'INVITED',
          lastActiveAt: null,
          invitedAt: new Date().toISOString(),
        });
        record(state, caller, 'Invited a person', `${email} as ${MEMBER_ROLE_LABEL[raw.role]}`);
        sent.push({ email, role: raw.role });
      }
    }
    return HttpResponse.json({ sent, rejected });
  }),

  // Departments ----------------------------------------------------------------------------------
  http.get('/api/departments', async ({ request }) => {
    await wait();
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const items = [...stateFor(caller.companyId).departments].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    return HttpResponse.json({ items });
  }),

  http.post('/api/departments', async ({ request }) => {
    await wait();
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const state = stateFor(caller.companyId);
    const input = checkDepartment(state, (await request.json()) as Partial<DepartmentInput>, null);
    if (input instanceof Response) return input;
    const department: Department = { id: nextId('dep'), ...input, people: 0, yearlySpendInr: 0 };
    state.departments.push(department);
    record(state, caller, 'Added a department', `${department.name} (${department.costCentre})`);
    return HttpResponse.json(department, { status: 201 });
  }),

  http.patch('/api/departments/:id', async ({ request, params }) => {
    await wait();
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const state = stateFor(caller.companyId);
    const department = state.departments.find((d) => d.id === params.id);
    if (!department) return apiError(404, 'NOT_FOUND', 'That department was removed');
    const input = checkDepartment(
      state,
      (await request.json()) as Partial<DepartmentInput>,
      department.id,
    );
    if (input instanceof Response) return input;
    Object.assign(department, input);
    record(state, caller, 'Changed a department', `${department.name} (${department.costCentre})`);
    return HttpResponse.json(department);
  }),

  http.delete('/api/departments/:id', async ({ request, params }) => {
    await wait();
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const state = stateFor(caller.companyId);
    const department = state.departments.find((d) => d.id === params.id);
    if (!department) return apiError(404, 'NOT_FOUND', 'That department was removed');
    state.departments = state.departments.filter((d) => d.id !== department.id);
    record(state, caller, 'Removed a department', department.name);
    return new HttpResponse(null, { status: 204 });
  }),

  // Approval chain & notifications ---------------------------------------------------------------
  http.get('/api/approval-chain', async ({ request }) => {
    await wait();
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    return HttpResponse.json(stateFor(caller.companyId).chain);
  }),

  http.put('/api/approval-chain', async ({ request }) => {
    await wait();
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const body = (await request.json()) as Partial<ApprovalChain>;
    const keys = ['appOwner', 'finance', 'procurement'] as const;
    const bad = keys.filter((k) => typeof body[k] !== 'boolean');
    if (bad.length) return validation(Object.fromEntries(bad.map((k) => [k, 'Choose on or off'])));
    const state = stateFor(caller.companyId);
    const before = state.chain;
    state.chain = {
      appOwner: body.appOwner!,
      finance: body.finance!,
      procurement: body.procurement!,
    };
    const names = { appOwner: 'App owner', finance: 'Finance', procurement: 'Procurement' };
    const changed = keys.filter((k) => before[k] !== state.chain[k]);
    if (changed.length) {
      record(
        state,
        caller,
        'Changed the approval chain',
        changed.map((k) => `${names[k]} turned ${state.chain[k] ? 'on' : 'off'}`).join(', '),
      );
    }
    return HttpResponse.json(state.chain);
  }),

  http.get('/api/merchant/notification-policy', async ({ request }) => {
    await wait();
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    return HttpResponse.json({ mode: stateFor(caller.companyId).mode });
  }),

  // validators/settings.ts notificationPolicyBody: strictly { mode }
  http.put('/api/merchant/notification-policy', async ({ request }) => {
    await wait();
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const body: unknown = await request.json().catch(() => null);
    const raw =
      typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : null;
    const extra = raw ? Object.keys(raw).filter((k) => k !== 'mode') : [];
    const mode = raw?.mode;
    if (!raw || extra.length > 0 || !NOTIFICATION_MODES.includes(mode as NotificationMode)) {
      return validation({
        mode: 'Choose instant, a daily 9 AM summary, or in-app only',
        ...Object.fromEntries(extra.map((k) => [k, `Unrecognized key: "${k}"`])),
      });
    }
    const state = stateFor(caller.companyId);
    if (state.mode !== mode) {
      state.mode = mode as NotificationMode;
      record(state, caller, 'Changed notifications', notificationLabel(state.mode));
    }
    return HttpResponse.json({ mode: state.mode });
  }),

  // Audit log ------------------------------------------------------------------------------------
  http.get('/api/audit', async ({ request }) => {
    await wait();
    const caller = callerOf(request, AUDIT_READERS);
    if (caller instanceof Response) return caller;
    const url = new URL(request.url);
    const type = url.searchParams.get('type');
    if (type !== null && !AUDIT_TYPES.includes(type as AuditType))
      return validation({ type: 'Unknown type' });
    const limit = Number(url.searchParams.get('limit') ?? 25);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      return validation({ limit: 'Use 1 to 100' });
    const cursor = url.searchParams.get('cursor');
    const start = cursor === null ? 0 : Number(cursor);
    if (!Number.isInteger(start) || start < 0) return validation({ cursor: 'Invalid cursor' });
    const all = stateFor(caller.companyId).audit.filter((e) => !type || e.type === type);
    const items = all.slice(start, start + limit);
    const end = start + items.length;
    return HttpResponse.json({ items, nextCursor: end < all.length ? String(end) : null });
  }),

  http.get('/api/audit/export.csv', async ({ request }) => {
    await wait();
    const caller = callerOf(request, AUDIT_READERS);
    if (caller instanceof Response) return caller;
    const type = new URL(request.url).searchParams.get('type');
    if (type !== null && !AUDIT_TYPES.includes(type as AuditType))
      return validation({ type: 'Unknown type' });
    const rows = stateFor(caller.companyId)
      .audit.filter((e) => !type || e.type === type)
      .map((e) => [
        formatDateTime(e.at),
        e.who?.name ?? 'SpendWise',
        e.who?.email ?? '',
        e.what,
        e.item ?? '',
        e.type,
      ]);
    const csv = toCsv([['When', 'Who', 'Email', 'What', 'Item', 'Type'], ...rows]);
    return new HttpResponse(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8' } });
  }),

  // Company --------------------------------------------------------------------------------------
  // Only owners and admins may change General; the change is logged, then the setup mock saves it
  http.patch('/api/merchant', async ({ request }) => {
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const body = (await request.clone().json()) as { name?: string };
    if ((body.name?.trim().length ?? 0) >= 2) {
      record(stateFor(caller.companyId), caller, 'Changed company details', body.name!.trim());
    }
    return undefined; // falls through to the setup mock (mocks/onboarding.ts)
  }),

  // The logo too: owners and admins only, and logged like the API does ("Changed the company logo")
  http.post('/api/merchant/logo', async ({ request }) => {
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const file = (await request.clone().formData()).get('file');
    const ok =
      file instanceof File &&
      ['image/png', 'image/jpeg', 'image/webp'].includes(file.type) &&
      file.size <= 1024 * 1024;
    if (ok) record(stateFor(caller.companyId), caller, 'Changed the company logo', null);
    return undefined; // the setup mock checks and stores it
  }),

  http.delete('/api/merchant/logo', ({ request }) => {
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    record(stateFor(caller.companyId), caller, 'Removed the company logo', null);
    return undefined;
  }),

  http.delete('/api/merchant', async ({ request }) => {
    await delay(env.isTest ? 0 : 800);
    const caller = callerOf(request, EDITORS);
    if (caller instanceof Response) return caller;
    const { confirmName } = (await request.json()) as { confirmName?: unknown };
    const membership = mockAccounts[caller.email]!.memberships.find(
      (m) => m.companyId === caller.companyId,
    )!;
    if (typeof confirmName !== 'string' || confirmName.trim() !== membership.name.trim()) {
      return apiError(
        422,
        'NAME_MISMATCH',
        `The name doesn't match. Type ${membership.name} exactly.`,
      );
    }
    for (const account of Object.values(mockAccounts)) {
      account.memberships = account.memberships.filter((m) => m.companyId !== caller.companyId);
    }
    states.delete(caller.companyId);
    const restoreUntil = new Date(Date.now() + 30 * DAY * 60_000).toISOString();
    return HttpResponse.json({ restoreUntil });
  }),
];

/** The department rules from lib/validation/settings.ts, checked again as the server would. */
function checkDepartment(
  state: CompanySettingsState,
  body: Partial<DepartmentInput>,
  editingId: string | null,
): Omit<Department, 'id' | 'people' | 'yearlySpendInr'> | Response {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const costCentre =
    typeof body.costCentre === 'string' ? body.costCentre.trim().toUpperCase() : '';
  const headId = body.headId ?? null;
  const others = state.departments.filter((d) => d.id !== editingId);
  const fields: Record<string, string> = {};
  if (name.length < 2 || name.length > 60)
    fields.name = 'Enter a department name (2 to 60 characters)';
  else if (others.some((d) => d.name.toLowerCase() === name.toLowerCase()))
    fields.name = 'There is already a department with this name';
  if (!COST_CENTRE_PATTERN.test(costCentre))
    fields.costCentre = 'Use 2 to 20 letters, numbers or dashes, e.g. CC-1001';
  else if (others.some((d) => d.costCentre.toUpperCase() === costCentre))
    fields.costCentre = 'Another department already uses this cost centre';
  const head =
    headId === null ? null : state.members.find((m) => m.id === headId && m.status === 'ACTIVE');
  if (headId !== null && !head) fields.headId = 'Choose someone who has joined the company';
  if (Object.keys(fields).length) return validation(fields);
  return { name, costCentre, headId: head?.id ?? null, headName: head ? label(head) : null };
}
