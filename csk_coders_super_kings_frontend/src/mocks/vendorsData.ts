import type {
  AccountManager,
  Money,
  SpendPoint,
  VendorApp,
  VendorBrief,
  VendorContract,
  VendorDetail,
  VendorListItem,
  VendorListResponse,
  VendorRecommendation,
  VendorRecord,
  VendorUpdate,
} from '@/api/vendors';
import { formatINR } from '@/lib/formatINR';

/*
 * Mock vendors, built the same way as the backend seed (api/src/seeds/company.ts):
 * Acme's 8 biggest vendors as on the design board, then 33 more that fill the rest of
 * ₹2.84 Cr across 86 subscriptions. Dates are days from today, like the seed.
 */

const DAY = 24 * 3600 * 1000;
const RENEWAL_WINDOW_DAYS = 60;

interface MockApp {
  id: string;
  name: string;
  cost: number;
  seats: number;
  used: number;
  renewInDays: number;
}

interface MockVendor {
  id: string;
  name: string;
  category: string;
  website: string | null;
  contactEmail: string | null;
  accountManager: AccountManager | null;
  notes: string | null;
  /** Growth a year, newest first: [this year vs last, the year before, ...]. */
  growth: [number, number, number];
  apps: MockApp[];
  contracts: {
    id: string;
    reference: string;
    appIdx: number | null;
    years: number;
    endInDays?: number;
    value?: number;
  }[];
  savings: {
    id: string;
    title: string;
    type: VendorRecommendation['type'];
    appIdx: number;
    amount: number;
  }[];
  mergedIntoId?: string;
}

const money = (value: number): Money => ({ value, formatted: formatINR(value) });
const am = (name: string, email: string): AccountManager => ({ name, email, phone: null });

/** Split an integer total in proportion to weights; the parts add up exactly. */
function split(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let rest = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest -= 1) out[order[k]![1]]! += 1;
  return out;
}

const ACME_PLAN: Omit<MockVendor, 'id' | 'contactEmail' | 'notes'>[] = [
  {
    name: 'Microsoft',
    category: 'Collaboration',
    website: 'microsoft.com',
    accountManager: am('Ritu Sharma', 'ritu.s@partner.example'),
    growth: [6.93 / 6.54 - 1, 6.54 / 6.1 - 1, 6.1 / 5.51 - 1],
    apps: [
      {
        id: 'a-ms365',
        name: 'Microsoft 365 E3',
        cost: 6_400_000,
        seats: 1650,
        used: 1624,
        renewInDays: 117,
      },
      {
        id: 'a-teams',
        name: 'Teams Premium',
        cost: 530_000,
        seats: 150,
        used: 123,
        renewInDays: 117,
      },
    ],
    contracts: [{ id: 'c-ea2291', reference: 'Enterprise agreement EA-2291', appIdx: 0, years: 3 }],
    savings: [
      {
        id: 's-ms365',
        title: 'Reclaim unused Microsoft 365 E3 seats',
        type: 'UNUSED_SEATS',
        appIdx: 0,
        amount: 305_556,
      },
    ],
  },
  {
    name: 'Salesforce',
    category: 'CRM',
    website: 'salesforce.com',
    accountManager: am('Arjun Mehta', 'arjun.m@partner.example'),
    growth: [0.08, 0.07, 0.09],
    apps: [
      {
        id: 'a-sales',
        name: 'Sales Cloud',
        cost: 4_200_000,
        seats: 310,
        used: 254,
        renewInDays: 41,
      },
    ],
    contracts: [
      { id: 'c-msa1187', reference: 'Master subscription agreement MSA-1187', appIdx: 0, years: 1 },
    ],
    savings: [],
  },
  {
    name: 'Atlassian',
    category: 'Engineering',
    website: 'atlassian.com',
    accountManager: am('Neha Kapoor', 'neha.k@partner.example'),
    growth: [0.04, 0.06, 0.05],
    apps: [
      { id: 'a-jira', name: 'Jira', cost: 1_330_000, seats: 300, used: 246, renewInDays: 208 },
      { id: 'a-conf', name: 'Confluence', cost: 880_000, seats: 300, used: 246, renewInDays: 208 },
    ],
    contracts: [{ id: 'c-at5520', reference: 'Cloud subscription AT-5520', appIdx: 0, years: 1 }],
    savings: [],
  },
  {
    name: 'Adobe',
    category: 'Design',
    website: 'adobe.com',
    accountManager: am('Sameer Rao', 'sameer.r@partner.example'),
    growth: [0, 0.03, 0.02],
    apps: [
      {
        id: 'a-cc-teams',
        name: 'Creative Cloud for teams',
        cost: 870_000,
        seats: 60,
        used: 49,
        renewInDays: 10,
      },
      {
        id: 'a-cc-pro',
        name: 'Creative Cloud Pro',
        cost: 470_000,
        seats: 45,
        used: 37,
        renewInDays: 129,
      },
    ],
    contracts: [{ id: 'c-vip3301', reference: 'VIP agreement VIP-3301', appIdx: 0, years: 1 }],
    savings: [
      {
        id: 's-adobe',
        title: 'Consolidate Creative Cloud for teams with a tool that does the same job',
        type: 'DUPLICATE_APP',
        appIdx: 0,
        amount: 287_582,
      },
    ],
  },
  {
    name: 'Figma',
    category: 'Design',
    website: 'figma.com',
    accountManager: am('Ananya Iyer', 'ananya.i@partner.example'),
    growth: [0.15, 0.2, 0.25],
    apps: [
      {
        id: 'a-figma',
        name: 'Figma Organization',
        cost: 920_000,
        seats: 85,
        used: 70,
        renewInDays: 86,
      },
    ],
    contracts: [{ id: 'c-fig0412', reference: 'Order form FIG-0412', appIdx: 0, years: 1 }],
    savings: [],
  },
  {
    name: 'Zoom',
    category: 'Collaboration',
    website: 'zoom.us',
    accountManager: am('Karan Malhotra', 'karan.m@partner.example'),
    growth: [-0.12, -0.05, 0.02],
    apps: [
      { id: 'a-zoom', name: 'Zoom Business', cost: 640_000, seats: 250, used: 205, renewInDays: 3 },
    ],
    contracts: [{ id: 'c-zm7781', reference: 'Order form ZM-7781', appIdx: 0, years: 1 }],
    savings: [],
  },
  {
    name: 'Miro',
    category: 'Collaboration',
    website: 'miro.com',
    accountManager: am('Pooja Nair', 'pooja.n@partner.example'),
    growth: [0, 0.1, 0.15],
    apps: [
      { id: 'a-miro', name: 'Miro Business', cost: 310_000, seats: 120, used: 98, renewInDays: 46 },
    ],
    contracts: [{ id: 'c-mr2203', reference: 'Order form MR-2203', appIdx: 0, years: 1 }],
    savings: [],
  },
  {
    name: 'DocuSign',
    category: 'Operations',
    website: 'docusign.com',
    accountManager: am('Vikram Desai', 'vikram.d@partner.example'),
    growth: [0.03, 0.04, 0.03],
    apps: [
      {
        id: 'a-docusign',
        name: 'DocuSign Business',
        cost: 270_000,
        seats: 40,
        used: 33,
        renewInDays: 30,
      },
    ],
    contracts: [{ id: 'c-ds5510', reference: 'Order form DS-5510', appIdx: 0, years: 1 }],
    savings: [
      {
        id: 's-docusign',
        title: 'Negotiate the DocuSign Business renewal',
        type: 'RENEWAL_NEGOTIATION',
        appIdx: 0,
        amount: 269_608,
      },
    ],
  },
];

const FILLER = [
  'Slack',
  'Google Workspace',
  'HubSpot',
  'GitHub',
  'GitLab',
  'Notion',
  'Asana',
  'Monday.com',
  'Canva',
  'Dropbox',
  'Box',
  'Okta',
  'Datadog',
  'New Relic',
  'PagerDuty',
  'Snowflake',
  'Tableau',
  'Workday',
  'ServiceNow',
  'Zendesk',
  'Intercom',
  'Twilio',
  'AWS Marketplace',
  'Airtable',
  'Smartsheet',
  '1Password',
  'CrowdStrike',
  'Zscaler',
  'Freshworks',
  'Mixpanel',
  'Segment',
  'LaunchDarkly',
  'Postman',
];
const CATEGORIES = [
  'Collaboration',
  'CRM',
  'Engineering',
  'Design',
  'Security',
  'Analytics',
  'HR',
  'Support',
];

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function buildCompany(opts: {
  prefix: string;
  plan: typeof ACME_PLAN;
  vendors: number;
  apps: number;
  spend: number;
  seats: number;
}): MockVendor[] {
  const planned: MockVendor[] = opts.plan.map((p) => ({
    ...p,
    id: `${opts.prefix}-${slug(p.name)}`,
    contactEmail: p.accountManager?.email ?? null,
    notes: null,
    apps: p.apps.map((a) => ({ ...a, id: `${opts.prefix}-${a.id}` })),
  }));
  const plannedApps = planned.reduce((s, v) => s + v.apps.length, 0);
  const fillerVendors = opts.vendors - planned.length;
  const fillerApps = opts.apps - plannedApps;
  const costs = split(
    opts.spend - planned.reduce((s, v) => s + v.apps.reduce((t, a) => t + a.cost, 0), 0),
    Array.from({ length: fillerApps }, (_, i) => (i % 3) + 3),
  );
  const seats = split(
    opts.seats - planned.reduce((s, v) => s + v.apps.reduce((t, a) => t + a.seats, 0), 0),
    new Array<number>(fillerApps).fill(1),
  );

  const fillers: MockVendor[] = Array.from({ length: fillerVendors }, (_, j) => {
    const g = (((j * 7) % 17) - 5) / 100;
    const name = FILLER[j % FILLER.length]!;
    return {
      id: `${opts.prefix}-${slug(name)}`,
      name,
      category: CATEGORIES[j % CATEGORIES.length]!,
      website: null,
      contactEmail: `accounts@vendor${j + 1}.example`,
      accountManager: null,
      notes: null,
      growth: [g, g, g],
      apps: [],
      contracts: [
        {
          id: `${opts.prefix}-of-${j}`,
          reference: `Order form OF-${2000 + planned.length + j}`,
          appIdx: 0,
          years: 1,
        },
      ],
      savings: [],
    };
  });
  for (let i = 0; i < fillerApps; i += 1) {
    const j = i % fillerVendors;
    const tier = Math.floor(i / fillerVendors);
    const v = fillers[j]!;
    v.apps.push({
      id: `${v.id}-app-${tier}`,
      name: tier === 0 ? v.name : `${v.name} ${tier === 1 ? 'Enterprise' : 'Add-on'}`,
      cost: costs[i]!,
      seats: seats[i]!,
      used: Math.round(seats[i]! * 0.82),
      renewInDays: 61 + ((i * 13) % 300),
    });
  }
  return [...planned, ...fillers];
}

const seedStore = (): Record<string, MockVendor[]> => ({
  c_acme: buildCompany({
    prefix: 'v',
    plan: ACME_PLAN,
    vendors: 41,
    apps: 86,
    spend: 28_400_000,
    seats: 4180,
  }),
  c_nova: buildCompany({
    prefix: 'nv',
    plan: [],
    vendors: 12,
    apps: 52,
    spend: 12_600_000,
    seats: 1900,
  }),
});

let store = seedStore();

/** Reset between tests. */
export function resetVendorsMock() {
  store = seedStore();
}

/* ---------- dates and figures ---------- */

const isoIn = (days: number) => {
  const d = new Date(Date.now() + days * DAY);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const yearlySpend = (v: MockVendor) => v.apps.reduce((s, a) => s + a.cost, 0);

/** Spend in the 12-month period k years back (0 = the last 12 months), per app growth. */
function spendYearsBack(v: MockVendor, k: number) {
  let total = 0;
  for (const a of v.apps) {
    let amount = a.cost;
    for (let y = 0; y < k; y += 1) amount = Math.round(amount / (1 + v.growth[y]!));
    total += amount;
  }
  return total;
}

const change = (v: MockVendor) => {
  const prev = spendYearsBack(v, 1);
  return prev > 0 ? Math.round(((yearlySpend(v) - prev) / prev) * 1000) / 1000 : null;
};

function nextRenewalDays(v: MockVendor) {
  return v.apps.length ? Math.min(...v.apps.map((a) => a.renewInDays)) : null;
}

function products(v: MockVendor) {
  const sorted = [...v.apps].sort((a, b) => b.cost - a.cost);
  if (!sorted.length) return null;
  const names = sorted
    .slice(0, 2)
    .map((a) => a.name)
    .join(', ');
  return sorted.length > 2 ? `${names} +${sorted.length - 2} more` : names;
}

const live = (companyId: string | null) =>
  (store[companyId ?? ''] ?? []).filter((v) => !v.mergedIntoId);

function item(v: MockVendor, total: number): VendorListItem {
  const days = nextRenewalDays(v);
  return {
    id: v.id,
    name: v.name,
    category: v.category,
    website: v.website,
    products: products(v),
    appsCount: v.apps.length,
    yearlySpend: money(yearlySpend(v)),
    shareOfSpend: total ? Math.round((yearlySpend(v) / total) * 1000) / 1000 : 0,
    changeVsLastYear: change(v),
    nextRenewal: days === null ? null : isoIn(days),
  };
}

export function vendorListFor(companyId: string | null, search: string): VendorListResponse {
  const all = live(companyId);
  const total = all.reduce((s, v) => s + yearlySpend(v), 0);
  const bySpend = [...all].sort(
    (a, b) => yearlySpend(b) - yearlySpend(a) || a.name.localeCompare(b.name),
  );
  const renewingApps = all.flatMap((v) =>
    v.apps.filter((a) => a.renewInDays <= RENEWAL_WINDOW_DAYS),
  );
  const prev = all.reduce((s, v) => s + spendYearsBack(v, 1), 0);
  const needle = search.trim().toLowerCase();
  const matches = needle
    ? bySpend.filter(
        (v) =>
          v.name.toLowerCase().includes(needle) ||
          v.apps.some((a) => a.name.toLowerCase().includes(needle)),
      )
    : bySpend;
  return {
    items: matches.map((v) => item(v, total)),
    nextCursor: null,
    total: matches.length,
    summary: {
      vendors: all.length,
      subscriptions: all.reduce((s, v) => s + v.apps.length, 0),
      yearlySpend: money(total),
      changeVsLastYear: prev ? Math.round(((total - prev) / prev) * 1000) / 1000 : null,
      top5Share: total
        ? Math.round((bySpend.slice(0, 5).reduce((s, v) => s + yearlySpend(v), 0) / total) * 1000) /
          1000
        : 0,
      renewingSoon: {
        days: RENEWAL_WINDOW_DAYS,
        vendors: all.filter((v) => (nextRenewalDays(v) ?? Infinity) <= RENEWAL_WINDOW_DAYS).length,
        atStake: money(renewingApps.reduce((s, a) => s + a.cost, 0)),
      },
    },
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function spendSeries(v: MockVendor): { byYear: SpendPoint[]; byQuarter: SpendPoint[] } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const years = [3, 2, 1, 0].map((k) => spendYearsBack(v, k));
  // Month n back (1 = last month) is 1/12 of the year it falls in.
  const monthAmount = (n: number) => (years[3 - Math.floor((n - 1) / 12)] ?? 0) / 12;
  const byYear = [3, 2, 1, 0].map((k) => ({
    label: String(new Date(y, m - 12 * k - 1, 1).getFullYear()),
    amount: money(years[3 - k]!),
  }));
  const qStart = m - (m % 3);
  const byQuarter = [4, 3, 2, 1].map((k) => {
    const first = new Date(y, qStart - 3 * k, 1);
    const back = m - (qStart - 3 * k); // months between quarter start and now
    const amount = Math.round(monthAmount(back) + monthAmount(back - 1) + monthAmount(back - 2));
    const fm = first.getMonth();
    return {
      label: `${MONTHS[fm]}–${MONTHS[fm + 2]} ${first.getFullYear()}`,
      amount: money(amount),
    };
  });
  return { byYear, byQuarter };
}

export function vendorDetailFor(companyId: string | null, id: string): VendorDetail | null {
  const all = live(companyId);
  const v = all.find((x) => x.id === id);
  if (!v) return null;
  const total = all.reduce((s, x) => s + yearlySpend(x), 0);
  const apps: VendorApp[] = [...v.apps]
    .sort((a, b) => b.cost - a.cost)
    .map((a) => ({
      id: a.id,
      name: a.name,
      category: v.category,
      status: 'ACTIVE',
      seatsPurchased: a.seats,
      seatsUsed: a.used,
      annualCost: money(a.cost),
      renewalDate: isoIn(a.renewInDays),
    }));
  const contracts: VendorContract[] = v.contracts.map((c) => {
    const app = c.appIdx === null ? undefined : v.apps[c.appIdx];
    const endInDays = c.endInDays ?? app?.renewInDays ?? 365;
    return {
      id: c.id,
      reference: c.reference,
      appId: app?.id ?? null,
      appName: app?.name ?? null,
      startDate: isoIn(endInDays - 365 * c.years + 1),
      endDate: isoIn(endInDays),
      value: money(c.value ?? yearlySpend(v) * c.years),
      autoRenew: false,
    };
  });
  const recs: VendorRecommendation[] = v.savings.map((s) => ({
    id: s.id,
    title: s.title,
    type: s.type,
    appId: v.apps[s.appIdx]?.id ?? null,
    appName: v.apps[s.appIdx]?.name ?? null,
    amount: money(s.amount),
  }));
  const days = nextRenewalDays(v);
  const { byYear, byQuarter } = spendSeries(v);
  return {
    id: v.id,
    name: v.name,
    category: v.category,
    contactEmail: v.contactEmail,
    website: v.website,
    accountManager: v.accountManager,
    notes: v.notes,
    products: products(v),
    updatedAt: new Date().toISOString(),
    kpis: {
      yearlySpend: money(yearlySpend(v)),
      shareOfSpend: total ? Math.round((yearlySpend(v) / total) * 1000) / 1000 : 0,
      changeVsLastYear: change(v),
      appsCount: v.apps.length,
      contractsCount: contracts.length,
      nextRenewal: days === null ? null : isoIn(days),
    },
    apps,
    contracts,
    spendByYear: byYear,
    spendByQuarter: byQuarter,
    openRecommendations: recs,
    openSavingsTotal: money(recs.reduce((s, r) => s + r.amount.value, 0)),
  };
}

/** Same rules as the backend's template brief (used when no AI key is set). */
export function vendorBriefFor(companyId: string | null, id: string): VendorBrief | null {
  const d = vendorDetailFor(companyId, id);
  if (!d) return null;
  const renewal = d.kpis.nextRenewal ? formatDay(d.kpis.nextRenewal) : null;
  const when = renewal ? `the ${renewal} renewal` : 'your next renewal';
  const big = d.apps[0];
  const unassigned = big ? big.seatsPurchased - big.seatsUsed : 0;
  const pct = d.kpis.changeVsLastYear === null ? 0 : Math.round(d.kpis.changeVsLastYear * 100);
  let text: string;
  if (!big)
    text =
      'You have no active subscriptions with this vendor. Check whether you still need any open contract.';
  else if (unassigned >= 5 && unassigned / big.seatsPurchased >= 0.01)
    text = `${unassigned.toLocaleString('en-IN')} of ${big.seatsPurchased.toLocaleString('en-IN')} ${big.name} seats are not assigned to anyone. Ask for a true-down before ${when}.`;
  else if (d.openRecommendations.length)
    text = `You have ${d.openRecommendations.length} open savings idea${d.openRecommendations.length === 1 ? '' : 's'} worth ${d.openSavingsTotal.formatted} a year with this vendor. Raise them before ${when}.`;
  else if (pct >= 5)
    text = `Spend is up ${pct}% on last year. Ask what the increase pays for before ${when}.`;
  else if (pct <= -5)
    text = `Spend is down ${-pct}% on last year. Make sure the quote for ${when} reflects the lower use.`;
  else
    text = `Spend is steady at ${d.kpis.yearlySpend.formatted} a year. Ask for a multi-year discount before ${when}.`;
  return { text, source: 'rules', generatedAt: new Date().toISOString() };
}

function formatDay(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]} ${y}`;
}

const record = (v: MockVendor): VendorRecord => ({
  id: v.id,
  name: v.name,
  website: v.website,
  accountManager: v.accountManager,
  notes: v.notes,
});

export function updateVendorMock(
  companyId: string | null,
  id: string,
  body: VendorUpdate,
): VendorRecord | null {
  const v = live(companyId).find((x) => x.id === id);
  if (!v) return null;
  if (body.accountManager !== undefined) v.accountManager = body.accountManager;
  if (body.notes !== undefined) v.notes = body.notes;
  if (body.website !== undefined) v.website = body.website;
  return record(v);
}

export function mergeVendorMock(companyId: string | null, id: string, intoId: string) {
  const all = live(companyId);
  const source = all.find((x) => x.id === id);
  const target = all.find((x) => x.id === intoId);
  if (!source || !target) return null;
  const moved = {
    apps: source.apps.length,
    contracts: source.contracts.length,
    spendRecords: source.apps.length * 48,
  };
  const offset = target.apps.length;
  target.apps.push(...source.apps);
  target.contracts.push(
    ...source.contracts.map((c) => ({
      ...c,
      appIdx: c.appIdx === null ? null : c.appIdx + offset,
    })),
  );
  target.savings.push(...source.savings.map((s) => ({ ...s, appIdx: s.appIdx + offset })));
  target.accountManager ??= source.accountManager;
  target.website ??= source.website;
  target.notes = [target.notes, source.notes].filter(Boolean).join('\n\n') || null;
  source.apps = [];
  source.contracts = [];
  source.savings = [];
  source.mergedIntoId = target.id;
  return { vendor: record(target), mergedVendorId: source.id, moved };
}
