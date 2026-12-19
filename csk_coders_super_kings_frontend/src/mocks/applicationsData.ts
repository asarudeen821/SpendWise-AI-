import type {
  Application,
  ApplicationCounts,
  ApplicationKpis,
  ApplicationOptions,
  ApplicationsResponse,
  ApplicationStatus,
  ApproveInput,
  FlagInput,
  FoundBy,
  NewApplication,
} from '@/api/applications';
import { formatINR } from '@/lib/formatINR';
import { MOCK_OWNERS, MOCK_TODAY } from './subscriptionsData';

/*
 * Applications for the mock API. Acme matches the design board: 94 apps (86 approved, 8 not),
 * ₹3.4 L a year on apps nobody approved, 5 overlapping, 3 found this month. Zenith has none.
 */

const money = (value: number) => ({ value, formatted: formatINR(value) });
const MONTH_START = `${MOCK_TODAY.slice(0, 8)}01`;

interface Row extends Application {
  /** The approved app this one overlaps with (kept when approved, for "Same job as"). */
  overlapsWith: { id: string; name: string; label: string } | null;
}

let seq = 0;
const nextId = () => `app_${(seq += 1).toString().padStart(3, '0')}`;

function approved(
  name: string,
  category: string,
  owner: string | null,
  users: number,
  cost: number,
  extra: Partial<Row> = {},
): Row {
  return {
    id: nextId(),
    name,
    category,
    owner: owner ? (MOCK_OWNERS.find((o) => o.name === owner) ?? null) : null,
    requestedBy: null,
    status: 'APPROVED',
    foundBy: ['PROCUREMENT'],
    foundVia: 'Procurement contract',
    users,
    subscriptions: 1,
    yearlySpend: money(cost),
    freePlan: false,
    advice: 'Well used.',
    alternative: null,
    overlapsWith: null,
    flagAction: null,
    reviewRequestedAt: null,
    firstSeenAt: '2024-04-01T00:00:00.000Z',
    ...extra,
  };
}

interface ShadowSeed {
  name: string;
  category: string;
  foundBy: FoundBy[];
  foundVia: string;
  users: number;
  cost: number;
  advice: string;
  firstSeen: string;
  overlaps?: { name: string; label: string };
  status?: ApplicationStatus;
  requestedBy?: string;
  reviewRequestedAt?: string;
}

const SHADOW: ShadowSeed[] = [
  {
    name: 'Notion',
    category: 'Notes',
    foundBy: ['SSO', 'CARD'],
    foundVia: 'Google sign-in (37 people)',
    users: 37,
    cost: 110_000,
    advice: 'Overlaps with Confluence, which you pay for.',
    firstSeen: '2026-07-16',
    overlaps: { name: 'Confluence', label: 'Confluence' },
  },
  {
    name: 'Canva Pro',
    category: 'Design',
    foundBy: ['CARD'],
    foundVia: 'Company card, 14 payments',
    users: 14,
    cost: 60_000,
    advice: 'Overlaps with Adobe Express in Creative Cloud.',
    firstSeen: '2026-08-30',
    overlaps: { name: 'Adobe Creative Cloud', label: 'Adobe' },
  },
  {
    name: 'Grammarly Business',
    category: 'Writing',
    foundBy: ['CARD'],
    foundVia: 'Expense claims, 9 people',
    users: 9,
    cost: 50_000,
    advice: 'No approved alternative.',
    firstSeen: '2026-09-24',
  },
  {
    name: 'Loom',
    category: 'Video',
    foundBy: ['SSO'],
    foundVia: 'Google sign-in (22 people)',
    users: 22,
    cost: 0,
    advice: 'Work videos stored in personal accounts.',
    firstSeen: '2026-12-01',
  },
  {
    name: 'Calendly',
    category: 'Scheduling',
    foundBy: ['CARD'],
    foundVia: 'Expense claims, 6 people',
    users: 6,
    cost: 20_000,
    advice: 'Owner asked for approval on 28 Nov.',
    firstSeen: '2026-10-04',
    status: 'UNDER_REVIEW',
    requestedBy: 'Ravi T.',
    reviewRequestedAt: '2026-11-28T10:00:00.000Z',
  },
  {
    name: 'ChatGPT Plus',
    category: 'AI assistant',
    foundBy: ['CARD'],
    foundVia: 'Company card, 11 payments',
    users: 11,
    cost: 50_000,
    advice: 'No approved alternative.',
    firstSeen: '2026-12-01',
  },
  {
    name: 'Otter.ai',
    category: 'Meetings',
    foundBy: ['CARD'],
    foundVia: 'Company card, 5 payments',
    users: 5,
    cost: 30_000,
    advice: 'No approved alternative.',
    firstSeen: '2026-12-02',
  },
  {
    name: 'Trello',
    category: 'Project management',
    foundBy: ['SSO', 'CARD'],
    foundVia: 'Google sign-in (18 people)',
    users: 18,
    cost: 20_000,
    advice: 'Overlaps with Jira, which you pay for.',
    firstSeen: '2026-05-07',
    overlaps: { name: 'Jira', label: 'Jira' },
  },
];

/** Approved apps after the three on the board: [name, category, yearly cost]. */
const MORE_APPROVED: [string, string, number][] = [
  ['Zoom Business', 'Collaboration', 640_000],
  ['Jira', 'Engineering', 1_330_000],
  ['Confluence', 'Engineering', 880_000],
  ['Figma Organization', 'Design', 920_000],
  ['Teams Premium', 'Collaboration', 530_000],
  ['Miro Business', 'Collaboration', 310_000],
  ['DocuSign Business', 'Operations', 270_000],
  ['Slack', 'Collaboration', 760_000],
  ['Google Workspace', 'Productivity', 690_000],
  ['HubSpot', 'CRM', 540_000],
  ['GitHub', 'Engineering', 480_000],
  ['GitLab', 'Engineering', 210_000],
  ['Lucid', 'Design', 150_000],
  ['Asana', 'Project management', 260_000],
  ['Monday.com', 'Project management', 180_000],
  ['Webex', 'Collaboration', 120_000],
  ['Dropbox', 'Storage', 230_000],
  ['Box', 'Storage', 160_000],
  ['Okta', 'Security', 620_000],
  ['Datadog', 'Engineering', 590_000],
  ['New Relic', 'Engineering', 260_000],
  ['PagerDuty', 'Engineering', 190_000],
  ['Snowflake', 'Analytics', 870_000],
  ['Tableau', 'Analytics', 410_000],
  ['Workday', 'HR', 980_000],
  ['ServiceNow', 'Support', 760_000],
  ['Zendesk', 'Support', 350_000],
  ['Intercom', 'Support', 240_000],
  ['Twilio', 'Engineering', 170_000],
  ['AWS Marketplace', 'Engineering', 450_000],
  ['Airtable', 'Productivity', 90_000],
  ['Smartsheet', 'Productivity', 110_000],
  ['1Password', 'Security', 140_000],
  ['CrowdStrike', 'Security', 720_000],
  ['Zscaler', 'Security', 530_000],
  ['Freshworks', 'Support', 130_000],
  ['Mixpanel', 'Analytics', 160_000],
  ['Segment', 'Analytics', 210_000],
  ['LaunchDarkly', 'Engineering', 120_000],
  ['Postman', 'Engineering', 95_000],
];
const TIERS = ['Enterprise', 'Add-on'];

function acmeApps(): Row[] {
  seq = 0;
  const rows: Row[] = [
    approved('Microsoft 365 E3', 'Productivity', 'Arun K.', 1604, 6_930_000),
    approved('Salesforce Sales Cloud', 'CRM', 'Priya N.', 176, 4_200_000),
    approved('Adobe Creative Cloud', 'Design', 'Meera S.', 76, 1_340_000, {
      subscriptions: 2,
      advice: '2 plans bought by Design and Marketing.',
    }),
  ];
  MORE_APPROVED.forEach(([name, category, cost], i) =>
    rows.push(
      approved(
        name,
        category,
        MOCK_OWNERS[i % MOCK_OWNERS.length]!.name,
        20 + ((i * 37) % 300),
        cost,
      ),
    ),
  );
  // Second tier of the larger vendors' products, until there are 86 approved apps
  for (let i = 0; rows.length < 86; i += 1) {
    const [base, category, cost] = MORE_APPROVED[(i + 7) % MORE_APPROVED.length]!;
    const name = `${base.split(' ')[0]} ${TIERS[Math.floor(i / MORE_APPROVED.length)] ?? 'Plus'}`;
    if (rows.some((r) => r.name === name)) continue;
    rows.push(
      approved(
        name,
        category,
        MOCK_OWNERS[i % MOCK_OWNERS.length]!.name,
        8 + ((i * 13) % 90),
        Math.round(cost / 4 / 1000) * 1000,
      ),
    );
  }
  const byName = (n: string) => rows.find((r) => r.name === n)!;
  // Approved apps that do the same job as another approved one
  for (const [name, other] of [
    ['Monday.com', 'Asana'],
    ['Box', 'Dropbox'],
  ] as const) {
    const alt = byName(other);
    Object.assign(byName(name), {
      overlapsWith: { id: alt.id, name: alt.name, label: alt.name },
      alternative: { id: alt.id, name: alt.name, label: alt.name },
      advice: `Same job as ${alt.name}.`,
    });
  }
  for (const s of SHADOW) {
    const alt = s.overlaps ? byName(s.overlaps.name) : null;
    const link = alt && s.overlaps ? { id: alt.id, name: alt.name, label: s.overlaps.label } : null;
    rows.push({
      id: nextId(),
      name: s.name,
      category: s.category,
      owner: null,
      requestedBy: s.requestedBy ?? null,
      status: s.status ?? 'NOT_APPROVED',
      foundBy: s.foundBy,
      foundVia: s.foundVia,
      users: s.users,
      subscriptions: 0,
      yearlySpend: money(s.cost),
      freePlan: s.cost === 0,
      advice: s.advice,
      alternative: link,
      overlapsWith: link,
      flagAction: null,
      reviewRequestedAt: s.reviewRequestedAt ?? null,
      firstSeenAt: `${s.firstSeen}T09:00:00.000Z`,
    });
  }
  return rows;
}

const store = new Map<string, Row[]>();
const undoStore = new Map<string, Row>();
const PEOPLE_TOLD = new Map<string, number>();

export function applicationsFor(companyId: string | null): Row[] {
  const key = companyId ?? 'none';
  if (!store.has(key)) store.set(key, companyId === 'c_acme' ? acmeApps() : []);
  return store.get(key)!;
}

export function resetApplicationsMock() {
  store.clear();
  undoStore.clear();
  PEOPLE_TOLD.clear();
}

const pending = (r: Row) => r.status === 'NOT_APPROVED' || r.status === 'UNDER_REVIEW';
const publicRow = ({ overlapsWith: _o, ...row }: Row): Application => row;

function kpisOf(rows: Row[]): ApplicationKpis {
  const inUse = rows.filter((r) => r.status !== 'BLOCKED');
  const paid = inUse.filter((r) => r.subscriptions > 0).length;
  const notApproved = rows.filter(pending);
  return {
    inUse: inUse.length,
    paid,
    freeOrPersonal: inUse.length - paid,
    approved: rows.filter((r) => r.status === 'APPROVED').length,
    notApproved: notApproved.length,
    notApprovedYearlySpend: money(notApproved.reduce((s, r) => s + r.yearlySpend.value, 0)),
    overlapping: inUse.filter((r) => r.overlapsWith !== null).length,
    foundThisMonth: rows.filter((r) => r.status !== 'APPROVED' && r.firstSeenAt >= MONTH_START)
      .length,
  };
}

function countsOf(rows: Row[]): ApplicationCounts {
  return {
    all: rows.length,
    approved: rows.filter((r) => r.status === 'APPROVED').length,
    notApproved: rows.filter((r) => r.status === 'NOT_APPROVED').length,
    underReview: rows.filter((r) => r.status === 'UNDER_REVIEW').length,
    blocked: rows.filter((r) => r.status === 'BLOCKED').length,
    sso: rows.filter((r) => r.foundBy.includes('SSO')).length,
    card: rows.filter((r) => r.foundBy.includes('CARD')).length,
  };
}

/** GET /api/applications: same filters, order (largest yearly spend first) and paging as the API. */
export function queryApplications(
  companyId: string | null,
  params: URLSearchParams,
): ApplicationsResponse {
  const rows = applicationsFor(companyId);
  const status = params.get('status');
  const foundBy = params.get('foundBy');
  const q = params.get('q')?.trim().toLowerCase();
  const limit = Math.min(Math.max(Number(params.get('limit') ?? 25) || 25, 1), 100);
  const offset = Number(params.get('cursor')?.replace(/^o:/, '') ?? 0) || 0;
  const matching = rows
    .filter((r) => !status || r.status === status)
    .filter((r) => !foundBy || r.foundBy.includes(foundBy as FoundBy))
    .filter(
      (r) => !q || r.name.toLowerCase().includes(q) || (r.category ?? '').toLowerCase().includes(q),
    )
    .sort((a, b) => b.yearlySpend.value - a.yearlySpend.value || (a.id < b.id ? 1 : -1));
  const page = matching.slice(offset, offset + limit);
  return {
    items: page.map(publicRow),
    nextCursor: offset + limit < matching.length ? `o:${offset + limit}` : null,
    total: matching.length,
    kpis: kpisOf(rows),
    counts: countsOf(rows),
  };
}

export function applicationOptionsFor(companyId: string | null): ApplicationOptions {
  return {
    owners: MOCK_OWNERS.map((o, i) => ({
      ...o,
      role: (['PROCUREMENT', 'OWNER', 'APP_OWNER', 'ADMIN', 'FINANCE'] as const)[i % 5]!,
    })),
    alternatives: applicationsFor(companyId)
      .filter((r) => r.status === 'APPROVED')
      .map((r) => ({ id: r.id, name: r.name, category: r.category }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export type MockResult<T> =
  | { ok: true; body: T }
  | { ok: false; status: number; code: string; message: string; fields?: Record<string, string> };
const fail = (status: number, code: string, message: string, fields?: Record<string, string>) =>
  ({ ok: false, status, code, message, fields }) as const;

function find(companyId: string | null, id: string) {
  return applicationsFor(companyId).find((r) => r.id === id);
}

const ownerOf = (id: string) => MOCK_OWNERS.find((o) => o.id === id) ?? null;
const dayMonth = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });

export function approveMock(
  companyId: string | null,
  id: string,
  input: Partial<ApproveInput>,
): MockResult<{
  application: Application;
  subscription: { id: string; name: string };
  owner: string;
}> {
  const row = find(companyId, id);
  if (!row) return fail(404, 'NOT_FOUND', 'App not found');
  const owner = input.ownerUserId ? ownerOf(input.ownerUserId) : null;
  if (!input.ownerUserId)
    return fail(400, 'VALIDATION_ERROR', 'Validation failed', { ownerUserId: 'Choose an owner' });
  if (row.status === 'APPROVED')
    return fail(409, 'ALREADY_APPROVED', `${row.name} is already approved`);
  if (row.status === 'BLOCKED')
    return fail(422, 'APP_BLOCKED', `${row.name} is blocked. Undo the block first.`);
  if (!owner) return fail(422, 'OWNER_NOT_MEMBER', 'The owner must be a member of this company');
  undoStore.set(id, { ...row });
  const seats = input.seats ?? Math.max(row.users, 1);
  Object.assign(row, {
    status: 'APPROVED',
    owner,
    foundBy: row.foundBy.includes('PROCUREMENT') ? row.foundBy : [...row.foundBy, 'PROCUREMENT'],
    foundVia: 'Procurement contract',
    subscriptions: row.subscriptions + 1,
    users: Math.min(row.users, seats),
    yearlySpend: money(input.yearlyCost ?? row.yearlySpend.value),
    freePlan: false,
    advice: row.overlapsWith ? `Same job as ${row.overlapsWith.name}.` : 'Well used.',
    reviewRequestedAt: null,
  } satisfies Partial<Row>);
  return {
    ok: true,
    body: {
      application: publicRow(row),
      subscription: { id: `sub_${row.id}`, name: row.name },
      owner: owner.name,
    },
  };
}

export function flagMock(
  companyId: string | null,
  id: string,
  input: Partial<FlagInput>,
): MockResult<{
  application: Application;
  notified: number;
  savingId: string | null;
  saving: { id: string; amount: number; formatted: string } | null;
}> {
  const row = find(companyId, id);
  if (!row) return fail(404, 'NOT_FOUND', 'App not found');
  if (input.action !== 'BLOCK' && input.action !== 'REPLACE') {
    return fail(400, 'VALIDATION_ERROR', 'Validation failed', {
      action: 'Choose block or replace',
    });
  }
  if (input.action === 'REPLACE' && !input.alternativeAppId) {
    return fail(400, 'VALIDATION_ERROR', 'Validation failed', {
      alternativeAppId: 'Choose the approved app to move to',
    });
  }
  if (row.status === 'APPROVED')
    return fail(422, 'APP_APPROVED', `${row.name} is approved. Manage it from Subscriptions.`);
  if (row.status === 'BLOCKED')
    return fail(409, 'ALREADY_BLOCKED', `${row.name} is already blocked`);
  const alt = input.alternativeAppId ? find(companyId, input.alternativeAppId) : undefined;
  if (input.alternativeAppId && (!alt || alt.status !== 'APPROVED' || alt.id === row.id)) {
    return fail(422, 'ALTERNATIVE_NOT_APPROVED', 'Choose an approved app to move people to');
  }
  undoStore.set(id, { ...row });
  const label = alt ? (row.overlapsWith?.id === alt.id ? row.overlapsWith.label : alt.name) : null;
  Object.assign(row, {
    status: 'BLOCKED',
    flagAction: input.action,
    advice:
      input.action === 'REPLACE' && label
        ? `Moving people to ${label}.`
        : 'Blocked. People who used it were told to stop.',
  } satisfies Partial<Row>);
  const saving = alt
    ? {
        id: `s_${row.id}`,
        amount: row.yearlySpend.value,
        formatted: formatINR(row.yearlySpend.value),
      }
    : null;
  PEOPLE_TOLD.set(id, row.users);
  return {
    ok: true,
    body: {
      application: publicRow(row),
      notified: row.users,
      savingId: saving?.id ?? null,
      saving,
    },
  };
}

export function askOwnerMock(
  companyId: string | null,
  id: string,
  input: { ownerUserId?: string },
): MockResult<{
  application: Application;
  owner: string;
}> {
  const row = find(companyId, id);
  if (!row) return fail(404, 'NOT_FOUND', 'App not found');
  if (!input.ownerUserId)
    return fail(400, 'VALIDATION_ERROR', 'Validation failed', { ownerUserId: 'Choose an owner' });
  if (row.status === 'APPROVED')
    return fail(409, 'ALREADY_APPROVED', `${row.name} is already approved`);
  if (row.status === 'BLOCKED')
    return fail(422, 'APP_BLOCKED', `${row.name} is blocked. Undo the block first.`);
  const owner = ownerOf(input.ownerUserId);
  if (!owner) return fail(422, 'OWNER_NOT_MEMBER', 'The owner must be a member of this company');
  undoStore.set(id, { ...row });
  const now = new Date().toISOString();
  Object.assign(row, {
    status: 'UNDER_REVIEW',
    owner,
    reviewRequestedAt: now,
    advice: `Owner asked for approval on ${dayMonth(now)}.`,
  } satisfies Partial<Row>);
  return { ok: true, body: { application: publicRow(row), owner: owner.name } };
}

export function undoMock(
  companyId: string | null,
  id: string,
): MockResult<{ application: Application; undone: string }> {
  const rows = applicationsFor(companyId);
  const i = rows.findIndex((r) => r.id === id);
  const before = undoStore.get(id);
  if (i < 0) return fail(404, 'NOT_FOUND', 'App not found');
  if (!before) return fail(422, 'UNDO_EXPIRED', 'This can no longer be undone');
  rows[i] = before;
  undoStore.delete(id);
  return { ok: true, body: { application: publicRow(before), undone: 'decision' } };
}

export function createMock(
  companyId: string | null,
  input: Partial<NewApplication>,
): MockResult<{
  application: Application;
  subscription: { id: string; name: string };
  owner: string;
}> {
  const name = input.name?.trim();
  if (!name)
    return fail(400, 'VALIDATION_ERROR', 'Validation failed', { name: 'Name is required' });
  const rows = applicationsFor(companyId);
  if (rows.some((r) => r.name.toLowerCase() === name.toLowerCase()))
    return fail(409, 'CONFLICT', `${name} is already in the list`);
  const owner = input.ownerUserId ? ownerOf(input.ownerUserId) : null;
  if (!owner) return fail(422, 'OWNER_NOT_MEMBER', 'The owner must be a member of this company');
  const row = approved(
    name,
    input.category ?? 'Uncategorised',
    owner.name,
    0,
    input.yearlyCost ?? 0,
    {
      id: `app_new_${rows.length + 1}`,
      firstSeenAt: new Date().toISOString(),
    },
  );
  rows.push(row);
  return {
    ok: true,
    body: {
      application: publicRow(row),
      subscription: { id: `sub_${row.id}`, name },
      owner: owner.name,
    },
  };
}
