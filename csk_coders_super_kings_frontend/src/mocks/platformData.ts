import type {
  CompanyPlan,
  PlatformCompany,
  PlatformCompanyPage,
  PlatformCompanyStatus,
} from '@/api/platform';
import { formatINR } from '@/lib/formatINR';

/*
 * Staff console store: Acme, Nova (on trial), Zenith (paused) and 20 more companies, so the list
 * pages (25 a page) and filters have something to work on. Shapes match the backend exactly.
 * Acme / Nova / Zenith use the same ids as the rest of the mock (c_acme, c_nova, c_zenith), so
 * "View read-only" opens their real mock screens.
 */

const HOUR = 3_600_000;
const TRIAL_DAYS = 30;

interface StoredCompany {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  plan: CompanyPlan;
  users: number;
  apps: number;
  spendTracked: number;
  /** Hours ago, or null if nobody has done anything yet. */
  activeHoursAgo: number | null;
  createdDaysAgo: number;
  paused: boolean;
  /** Integrations that need attention plus failed tasks. */
  openIssues: number;
}

const NAMES = [
  'Bluebird Logistics',
  'Cedar Health',
  'Delta Foods',
  'Ember Studios',
  'Fern Energy',
  'Granite Builders',
  'Harbor Finance',
  'Indigo Travel',
  'Juniper Schools',
  'Kestrel Media',
  'Lotus Pharma',
  'Maple Retail',
  'Nimbus Cloud',
  'Onyx Security',
  'Pebble Games',
  'Quartz Labs',
  'Rivet Motors',
  'Saffron Hotels',
  'Tidal Telecom',
  'Umber Textiles',
];
const PLANS: CompanyPlan[] = ['STARTER', 'GROWTH', 'ENTERPRISE', 'FREE'];

function seed(): StoredCompany[] {
  const named: StoredCompany[] = [
    {
      id: 'c_acme',
      name: 'Acme Corp',
      slug: 'acme',
      logoUrl: null,
      plan: 'GROWTH',
      users: 42,
      apps: 86,
      spendTracked: 3_86_00_000,
      activeHoursAgo: 3,
      createdDaysAgo: 400,
      paused: false,
      openIssues: 2,
    },
    {
      id: 'c_nova',
      name: 'Nova Retail',
      slug: 'nova',
      logoUrl: null,
      plan: 'FREE',
      users: 6,
      apps: 24,
      spendTracked: 42_00_000,
      activeHoursAgo: 26,
      createdDaysAgo: 10,
      paused: false,
      openIssues: 0,
    },
    {
      id: 'c_zenith',
      name: 'Zenith Labs',
      slug: 'zenith',
      logoUrl: null,
      plan: 'STARTER',
      users: 9,
      apps: 31,
      spendTracked: 1_10_00_000,
      activeHoursAgo: 24 * 12,
      createdDaysAgo: 200,
      paused: true,
      openIssues: 1,
    },
  ];
  const more = NAMES.map((name, i): StoredCompany => {
    const plan = PLANS[i % PLANS.length]!;
    return {
      id: `c_p${String(i + 1).padStart(2, '0')}`,
      name,
      slug: name.toLowerCase().split(' ')[0]!,
      logoUrl: null,
      plan,
      users: 5 + ((i * 7) % 60),
      apps: 10 + ((i * 11) % 90),
      spendTracked: (i + 1) * 9_50_000,
      // every fourth one hasn't been used for a few weeks
      activeHoursAgo: i % 4 === 3 ? 24 * (15 + i) : 2 + i * 5,
      // the FREE ones started recently, so they are on trial
      createdDaysAgo: plan === 'FREE' ? 5 + i : 60 + i * 10,
      paused: false,
      openIssues: i % 6 === 0 ? 1 : 0,
    };
  });
  return [...named, ...more];
}

let companies: StoredCompany[] = seed();

export function resetPlatformMock() {
  companies = seed();
}

const statusOf = (c: StoredCompany): PlatformCompanyStatus =>
  c.paused ? 'PAUSED' : c.plan === 'FREE' && c.createdDaysAgo < TRIAL_DAYS ? 'TRIAL' : 'ACTIVE';

const lastActiveAt = (c: StoredCompany) =>
  c.activeHoursAgo === null ? null : new Date(Date.now() - c.activeHoursAgo * HOUR).toISOString();

function toItem(c: StoredCompany): PlatformCompany {
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    logoUrl: c.logoUrl,
    plan: c.plan,
    users: c.users,
    apps: c.apps,
    spendTracked: c.spendTracked,
    spendTrackedFormatted: formatINR(c.spendTracked),
    lastActiveAt: lastActiveAt(c),
    status: statusOf(c),
  };
}

const byName = (a: StoredCompany, b: StoredCompany) =>
  a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id);

export function listCompanies(q: {
  search?: string;
  status?: PlatformCompanyStatus;
  offset: number;
  limit: number;
}): Omit<PlatformCompanyPage, 'nextCursor'> & { nextOffset: number | null } {
  const needle = q.search?.toLowerCase();
  const matching = companies
    .filter(
      (c) =>
        !needle || c.name.toLowerCase().includes(needle) || c.slug.toLowerCase().includes(needle),
    )
    .sort(byName);
  const filtered = q.status ? matching.filter((c) => statusOf(c) === q.status) : matching;
  const page = filtered.slice(q.offset, q.offset + q.limit);
  const next = q.offset + q.limit;
  const count = (s: PlatformCompanyStatus) => matching.filter((c) => statusOf(c) === s).length;

  return {
    items: page.map(toItem),
    nextOffset: next < filtered.length ? next : null,
    kpis: {
      companies: companies.length,
      activeThisWeek: companies.filter(
        (c) => c.activeHoursAgo !== null && c.activeHoursAgo < 7 * 24,
      ).length,
      spendTracked: companies.reduce((sum, c) => sum + c.spendTracked, 0),
      openIssues: companies.reduce((sum, c) => sum + c.openIssues, 0),
    },
    counts: {
      all: matching.length,
      active: count('ACTIVE'),
      trial: count('TRIAL'),
      paused: count('PAUSED'),
    },
  };
}

export type StatusChangeResult =
  | { ok: true; company: PlatformCompany }
  | { ok: false; status: 404 | 409; code: string; message: string };

export function setCompanyPaused(id: string, paused: boolean): StatusChangeResult {
  const company = companies.find((c) => c.id === id);
  if (!company) return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Company not found' };
  if (company.paused === paused) {
    return paused
      ? {
          ok: false,
          status: 409,
          code: 'ALREADY_PAUSED',
          message: 'This company is already paused',
        }
      : { ok: false, status: 409, code: 'NOT_PAUSED', message: 'This company is not paused' };
  }
  company.paused = paused;
  return { ok: true, company: toItem(company) };
}

export const findCompany = (id: string) => {
  const c = companies.find((x) => x.id === id);
  return c ? toItem(c) : undefined;
};

export const READ_ONLY_TTL_MS = 30 * 60_000;
