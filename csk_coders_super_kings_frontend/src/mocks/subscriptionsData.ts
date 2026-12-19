import type { Attention, NewSubscription, Subscription } from '@/api/subscriptions';

/** The day the sample numbers were made for. Keeps "Renewing soon · 7" the same whenever the app runs. */
export const MOCK_TODAY = '2026-12-03';
const DAY = 24 * 3600 * 1000;
const daysUntil = (iso: string) => Math.round((Date.parse(iso) - Date.parse(MOCK_TODAY)) / DAY);

export const MOCK_DEPARTMENTS = [
  'Sales',
  'Engineering',
  'IT',
  'Design',
  'Finance',
  'Legal',
  'Marketing',
  'Operations',
];
export const MOCK_OWNERS = [
  { id: 'u_priya', name: 'Priya N.' },
  { id: 'u_arun', name: 'Arun K.' },
  { id: 'u_meera', name: 'Meera S.' },
  { id: 'u_vikram', name: 'Vikram R.' },
  { id: 'u_kavya', name: 'Kavya L.' },
];
const owner = (name: string) => MOCK_OWNERS.find((o) => o.name === name) ?? null;

/** Split a total into parts proportional to weights, adding up exactly. */
function split(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let rest = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest -= 1) out[order[k]![1]!] += 1;
  return out;
}

const NOTE: Record<Attention, string> = {
  good: 'Well used. Nothing to do.',
  low: 'Most seats untouched for 60 days.',
  overlap: 'Users also have a similar tool.',
  decide: 'Notice period ends soon.',
};

interface Seed {
  name: string;
  plan?: string;
  category: string;
  owner: string;
  used: number;
  paid: number;
  cost: number;
  renews: string;
  kind: Attention;
  note?: string;
  dept: string;
}

/** The first eight rows are the design board's, exactly. */
const BOARD: Seed[] = [
  {
    name: 'Salesforce Sales Cloud',
    category: 'CRM',
    owner: 'Priya N.',
    used: 176,
    paid: 200,
    cost: 4_200_000,
    renews: '2027-01-14',
    kind: 'good',
    dept: 'Sales',
  },
  {
    name: 'Microsoft 365 E3',
    category: 'Productivity',
    owner: 'Arun K.',
    used: 1604,
    paid: 1650,
    cost: 6_930_000,
    renews: '2027-03-31',
    kind: 'good',
    dept: 'IT',
  },
  {
    name: 'Adobe Creative Cloud',
    // The same plan Renewals and People show for Adobe
    plan: 'All Apps',
    category: 'Design',
    owner: 'Meera S.',
    used: 76,
    paid: 120,
    cost: 1_180_000,
    renews: '2026-12-14',
    kind: 'low',
    note: '48 people use only one Adobe app.',
    dept: 'Design',
  },
  {
    name: 'Zoom Business',
    category: 'Meetings',
    owner: 'Arun K.',
    used: 156,
    paid: 380,
    cost: 640_000,
    renews: '2026-12-07',
    kind: 'overlap',
    note: '312 users also have Microsoft Teams.',
    dept: 'IT',
  },
  {
    name: 'Jira Software',
    category: 'Engineering',
    owner: 'Vikram R.',
    used: 402,
    paid: 450,
    cost: 1_620_000,
    renews: '2027-06-30',
    kind: 'good',
    dept: 'Engineering',
  },
  {
    name: 'Miro Business',
    category: 'Whiteboard',
    owner: 'Meera S.',
    used: 35,
    paid: 120,
    cost: 310_000,
    renews: '2027-01-19',
    kind: 'low',
    note: 'Most boards untouched for 60 days.',
    dept: 'Design',
  },
  {
    name: 'Figma Organization',
    category: 'Design',
    owner: 'Meera S.',
    used: 58,
    paid: 64,
    cost: 920_000,
    renews: '2027-02-28',
    kind: 'good',
    note: '6 idle seats can go to Product.',
    dept: 'Design',
  },
  {
    name: 'DocuSign Business',
    category: 'Legal',
    owner: 'Kavya L.',
    used: 22,
    paid: 60,
    cost: 270_000,
    renews: '2027-01-03',
    kind: 'decide',
    note: 'Notice period ends tomorrow.',
    dept: 'Legal',
  },
];

const MORE = [
  'Slack',
  'Notion',
  'Asana',
  'GitHub Enterprise',
  'GitLab Premium',
  'Datadog',
  'New Relic',
  'PagerDuty',
  'Okta',
  'Zendesk',
  'HubSpot Marketing',
  'Intercom',
  'Mailchimp',
  'Canva Teams',
  'Dropbox Business',
  'Box Enterprise',
  'Tableau',
  'Looker Studio',
  'Snowflake',
  'Airtable',
  'Smartsheet',
  'Monday.com',
  'ClickUp',
  'Trello Premium',
  'Confluence',
  'Bitbucket',
  'Postman',
  'LaunchDarkly',
  'Segment',
  'Mixpanel',
  'Amplitude',
  'Hotjar',
  'Calendly',
  'Loom',
  'Lucidchart',
  'Webex',
  'Google Workspace',
  'Workday',
  'BambooHR',
  'Gusto',
  'Expensify',
  'Zoho Books',
  'Freshdesk',
  'Twilio',
  'SendGrid',
  'Stripe Billing',
  'Cloudflare',
  'CrowdStrike',
  'Zscaler',
  '1Password',
  'LastPass',
  'Sentry',
  'Vercel',
  'Netlify',
  'Heroku',
  'MongoDB Atlas',
  'Elastic Cloud',
  'Grafana Cloud',
  'Retool',
  'Zapier',
  'Make',
  'Typeform',
  'SurveyMonkey',
  'Qualtrics',
  'ServiceNow',
  'Jamf',
  'Miro Education',
  'Pitch',
  'Descript',
  'Otter.ai',
  'Gong',
  'Outreach',
  'Apollo',
  'ZoomInfo',
  'DocSend',
  'PandaDoc',
  'Ramp',
  'Brex',
];
const CATEGORIES = [
  'Collaboration',
  'Engineering',
  'Analytics',
  'Security',
  'Support',
  'Marketing',
  'HR',
  'Finance',
];

function build(total: number, count: number, apps: number): Seed[] {
  const board = apps === 86 ? BOARD : BOARD.slice(0, 0);
  const rest = apps - board.length;
  const boardCost = board.reduce((a, b) => a + b.cost, 0);
  const costs = split(
    total - boardCost,
    Array.from({ length: rest }, (_, i) => ((i * 7) % 11) + 1),
  );
  // Among the rest: 4 overlaps, 5 "decide soon", 6 low use, 2 renewing soon; everything else is fine
  const kindAt = (i: number): Attention =>
    i < 4 ? 'overlap' : i < 9 ? 'decide' : i < 15 ? 'low' : 'good';
  const generated: Seed[] = Array.from({ length: rest }, (_, i) => {
    const kind = kindAt((i * 5) % rest < 15 ? (i * 5) % rest : 15 + i);
    const paid = 10 + ((i * 37) % 290);
    const ratio = kind === 'good' ? 0.8 + ((i % 5) / 100) * 4 : kind === 'low' ? 0.3 : 0.45;
    const renews =
      i === 3
        ? '2027-01-25'
        : i === 11
          ? '2027-02-01'
          : new Date(Date.parse('2027-03-05') + ((i * 9) % 280) * DAY).toISOString().slice(0, 10);
    return {
      name: MORE[i % MORE.length]! + (i >= MORE.length ? ' Add-on' : ''),
      category: CATEGORIES[i % CATEGORIES.length]!,
      owner: MOCK_OWNERS[i % MOCK_OWNERS.length]!.name,
      used: Math.round(paid * ratio),
      paid,
      cost: costs[i]!,
      renews,
      kind,
      dept: MOCK_DEPARTMENTS[i % MOCK_DEPARTMENTS.length]!,
    };
  });
  void count;
  return [...board, ...generated];
}

const toSubscription = (s: Seed, index: number, prefix: string): Subscription => ({
  id: `${prefix}_${index + 1}`,
  name: s.name,
  category: s.category,
  vendor: s.name.split(' ')[0]!,
  plan: s.plan ?? (s.name.split(' ').slice(1).join(' ') || 'Standard'),
  department: s.dept,
  owner: owner(s.owner),
  seatsUsed: s.used,
  seatsPaid: s.paid,
  yearlyCost: s.cost,
  renewsOn: s.renews,
  status: 'active',
  attention: { kind: s.kind, note: s.note ?? NOTE[s.kind] },
});

/** Sample companies: Acme Corp (86 apps, ₹2.84 Cr), Nova Retail (52 apps, ₹1.26 Cr). Others have none yet. */
const make = (companyId: string | null): Subscription[] => {
  if (companyId === 'c_acme')
    return build(28_400_000, 86, 86).map((s, i) => toSubscription(s, i, 'acme'));
  if (companyId === 'c_nova')
    return build(12_600_000, 52, 52).map((s, i) => toSubscription(s, i, 'nova'));
  return [];
};

const store = new Map<string, Subscription[]>();
export const subscriptionsFor = (companyId: string | null): Subscription[] => {
  const key = companyId ?? '';
  if (!store.has(key)) store.set(key, make(companyId));
  return store.get(key)!;
};
export const resetSubscriptions = () => store.clear();

const renewingSoon = (s: Subscription) =>
  s.status === 'active' &&
  s.renewsOn !== null &&
  daysUntil(s.renewsOn) >= 0 &&
  daysUntil(s.renewsOn) <= 60;

const sorters: Record<string, (a: Subscription, b: Subscription) => number> = {
  name: (a, b) => a.name.localeCompare(b.name),
  cost: (a, b) => a.yearlyCost - b.yearlyCost,
  renewal: (a, b) => (a.renewsOn ?? '9999').localeCompare(b.renewsOn ?? '9999'),
};

/** The apps the filters match, in the order asked for: the same filters GET /subscriptions and /subscriptions/export.csv take. */
export function filterSubscriptions(all: Subscription[], p: URLSearchParams): Subscription[] {
  const filter = p.get('filter');
  let rows =
    p.get('status') === 'CANCELLED'
      ? all.filter((s) => s.status === 'cancelled')
      : all.filter((s) => s.status === 'active');
  if (filter === 'needsLook') rows = rows.filter((s) => s.attention.kind !== 'good');
  if (filter === 'overlap') rows = rows.filter((s) => s.attention.kind === 'overlap');
  if (filter === 'renew60') rows = rows.filter(renewingSoon);
  const text = p.get('search')?.trim().toLowerCase();
  if (text)
    rows = rows.filter((s) => `${s.name} ${s.owner?.name ?? ''}`.toLowerCase().includes(text));
  const dept = p.get('dept');
  if (dept) rows = rows.filter((s) => s.department === dept);
  const owner = p.get('owner');
  if (owner) rows = rows.filter((s) => s.owner?.id === owner);
  const sort = p.get('sort') ?? 'cost';
  // Cost starts with the biggest, renewal with the soonest, name with A
  const desc = (p.get('dir') ?? (sort === 'cost' ? 'desc' : 'asc')) === 'desc';
  const sorter = sorters[sort];
  return sorter ? [...rows].sort((x, y) => (desc ? -sorter(x, y) : sorter(x, y))) : rows;
}

const STATUS = { active: 'ACTIVE', cancelling: 'CANCELLING', cancelled: 'CANCELLED' } as const;

/** One subscription the way the server sends it. */
export const toRawSubscription = (s: Subscription) => ({
  id: s.id,
  name: s.name,
  category: s.category,
  vendor: { id: `v_${s.vendor}`, name: s.vendor },
  plan: s.plan,
  department: { id: `d_${s.department}`, name: s.department },
  owner: s.owner,
  seatsPaid: s.seatsPaid,
  seatsUsed30d: s.seatsUsed,
  yearlyCost: s.yearlyCost,
  renewalDate: s.renewsOn,
  status: STATUS[s.status],
  attention: s.attention,
});

/** GET /subscriptions: one page and the cursor for the next (here, the offset). Counts cover the whole company. */
export function querySubscriptions(all: Subscription[], p: URLSearchParams) {
  const live = all.filter((s) => s.status === 'active');
  const rows = filterSubscriptions(all, p);
  const limit = Math.min(Math.max(Number(p.get('limit') ?? 25) || 25, 1), 100);
  const from = Number(p.get('cursor') ?? 0) || 0;
  return {
    items: rows.slice(from, from + limit).map(toRawSubscription),
    nextCursor: from + limit < rows.length ? String(from + limit) : null,
    counts: {
      all: live.length,
      renew60: all.filter(renewingSoon).length,
      lowUse: live.filter((s) => s.attention.kind !== 'good').length,
      notApproved: 0,
      cancelled: all.length - live.length,
      needsLook: live.filter((s) => s.attention.kind !== 'good').length,
      renewingSoon: all.filter(renewingSoon).length,
      overlapping: live.filter((s) => s.attention.kind === 'overlap').length,
    },
  };
}

/** GET /subscriptions/export.csv: every matching app, not one page. */
export function exportSubscriptionsText(all: Subscription[], p: URLSearchParams): string {
  const rows = filterSubscriptions(all, p);
  const cell = (v: string | number) =>
    /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  return [
    'App,Vendor,Plan,Department,Owner,Seats used,Seats paid,Yearly cost (INR),Renews on,Status',
    ...rows.map((s) =>
      [
        s.name,
        s.vendor,
        s.plan,
        s.department,
        s.owner?.name ?? '',
        s.seatsUsed,
        s.seatsPaid,
        s.yearlyCost,
        s.renewsOn ?? '',
        s.status,
      ]
        .map(cell)
        .join(','),
    ),
  ].join('\n');
}

export function addSubscription(companyId: string | null, input: NewSubscription): Subscription {
  const list = subscriptionsFor(companyId);
  const perYear = input.billingCycle === 'monthly' ? input.price * 12 : input.price;
  const created: Subscription = {
    id: `${companyId ?? 'x'}_new_${list.length + 1}`,
    name: input.name,
    category: 'Other',
    vendor: input.vendor,
    plan: input.plan,
    department: input.department,
    owner: MOCK_OWNERS.find((o) => o.id === input.ownerId) ?? null,
    seatsUsed: 0,
    seatsPaid: input.seatsPaid,
    yearlyCost: perYear,
    renewsOn: input.renewsOn,
    status: 'active',
    attention: { kind: 'good', note: 'New. Usage appears after the next sync.' },
  };
  list.unshift(created);
  return created;
}

export function changeOwner(companyId: string | null, ids: string[], ownerId: string): number {
  const next = MOCK_OWNERS.find((o) => o.id === ownerId) ?? null;
  let n = 0;
  subscriptionsFor(companyId).forEach((s) => {
    if (ids.includes(s.id)) {
      s.owner = next;
      n += 1;
    }
  });
  return n;
}

/** PATCH /subscriptions/:id: changes only the fields that are given. null when the subscription is not there. */
export function patchSubscription(
  companyId: string | null,
  id: string,
  patch: {
    ownerUserId?: string | null;
    departmentId?: string | null;
    renewalDate?: string | null;
    status?: 'ACTIVE' | 'CANCELLING' | 'CANCELLED';
  },
): Subscription | null {
  const sub = subscriptionsFor(companyId).find((s) => s.id === id);
  if (!sub) return null;
  if (patch.ownerUserId !== undefined)
    sub.owner = MOCK_OWNERS.find((o) => o.id === patch.ownerUserId) ?? null;
  if (patch.departmentId !== undefined && patch.departmentId !== null)
    sub.department = patch.departmentId;
  if (patch.renewalDate !== undefined) sub.renewsOn = patch.renewalDate;
  if (patch.status !== undefined)
    sub.status =
      patch.status === 'CANCELLED'
        ? 'cancelled'
        : patch.status === 'CANCELLING'
          ? 'cancelling'
          : 'active';
  return sub;
}
