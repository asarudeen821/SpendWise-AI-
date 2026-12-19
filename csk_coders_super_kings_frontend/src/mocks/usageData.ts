import type {
  AppUsage,
  TeamUsage,
  UsageKpis,
  UsageOrder,
  UsagePeriod,
  UsagePoint,
  UsageQuery,
  UsageSummary,
  UsageTrend,
} from '@/api/usage';
import { formatINR } from '@/lib/formatINR';
import { subscriptionsFor, MOCK_TODAY } from './subscriptionsData';

/*
 * Usage analytics for the mock companies. Acme over 6 months is the design board word for word;
 * other periods and the filters are derived from it, the same way the API narrows its numbers.
 * Companies other than Acme and Nova have no usage yet (empty state).
 */

const TARGET = 85;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface TeamSpec {
  id: string;
  team: string;
  people: number;
  cost: number;
  pct: number;
  appsPerPerson: number;
}
interface AppSpec {
  name: string;
  pct: number;
  idea?: string;
}
interface CompanySpec {
  paidSeats: number;
  peopleActive: number;
  changePct: number;
  /** Seats in use at each month end, Jan…Dec (the last 6 are the board's). */
  year: number[];
  appsUnder50: number;
  appsUnder50Cost: number;
  appsPerPerson: number;
  teams: TeamSpec[];
  apps: AppSpec[];
  /** The board's caption for the whole company over 6 months. */
  boardCaption?: string;
}

const ACME: CompanySpec = {
  paidSeats: 4180,
  peopleActive: 3412,
  changePct: 3,
  year: [66, 67, 68, 70, 71, 72, 74, 76, 78, 79, 81, 82],
  appsUnder50: 12,
  appsUnder50Cost: 1_940_000,
  appsPerPerson: 6.3,
  teams: [
    {
      id: 'dept_engineering',
      team: 'Engineering',
      people: 1210,
      cost: 7_800_000,
      pct: 91,
      appsPerPerson: 7.4,
    },
    {
      id: 'dept_finance',
      team: 'Finance',
      people: 140,
      cost: 900_000,
      pct: 88,
      appsPerPerson: 5.2,
    },
    { id: 'dept_sales', team: 'Sales', people: 820, cost: 7_100_000, pct: 86, appsPerPerson: 6.1 },
    {
      id: 'dept_support',
      team: 'Support',
      people: 640,
      cost: 2_400_000,
      pct: 79,
      appsPerPerson: 4.8,
    },
    {
      id: 'dept_design',
      team: 'Design',
      people: 150,
      cost: 3_100_000,
      pct: 71,
      appsPerPerson: 9.1,
    },
    {
      id: 'dept_marketing',
      team: 'Marketing',
      people: 260,
      cost: 2_200_000,
      pct: 64,
      appsPerPerson: 6.6,
    },
  ],
  apps: [
    { name: 'Microsoft 365 E3', pct: 97 },
    { name: 'Slack Business+', pct: 92 },
    { name: 'Figma Organization', pct: 91 },
    { name: 'Jira Software', pct: 89 },
    { name: 'GitHub Enterprise', pct: 86 },
    { name: 'Salesforce Sales Cloud', pct: 84 },
    { name: 'Zendesk Suite', pct: 76 },
    { name: 'Notion Plus', pct: 68 },
    { name: 'Adobe Creative Cloud', pct: 63, idea: 'idea_3' },
    { name: 'Zoom Business', pct: 41, idea: 'idea_1' },
    { name: 'DocuSign Business', pct: 37, idea: 'idea_10' },
    { name: 'Miro Business', pct: 29, idea: 'idea_4' },
  ],
  boardCaption: 'Up from 74% to 82% as unused seats were removed. Still 3 points below target.',
};

const NOVA: CompanySpec = {
  paidSeats: 1460,
  peopleActive: 288,
  changePct: 1,
  year: [70, 71, 71, 72, 73, 73, 74, 75, 75, 76, 77, 78],
  appsUnder50: 5,
  appsUnder50Cost: 640_000,
  appsPerPerson: 4.6,
  teams: [
    {
      id: 'nova_dept_stores',
      team: 'Stores',
      people: 140,
      cost: 2_100_000,
      pct: 81,
      appsPerPerson: 3.9,
    },
    {
      id: 'nova_dept_buying',
      team: 'Buying',
      people: 60,
      cost: 1_400_000,
      pct: 77,
      appsPerPerson: 5.1,
    },
    {
      id: 'nova_dept_finance',
      team: 'Finance',
      people: 40,
      cost: 900_000,
      pct: 74,
      appsPerPerson: 4.4,
    },
    {
      id: 'nova_dept_marketing',
      team: 'Marketing',
      people: 80,
      cost: 1_300_000,
      pct: 68,
      appsPerPerson: 5.8,
    },
  ],
  apps: [
    { name: 'Shopify Plus', pct: 94 },
    { name: 'Microsoft 365 E3', pct: 90 },
    { name: 'Slack', pct: 83 },
    { name: 'Zendesk Suite', pct: 71 },
    { name: 'Asana', pct: 52 },
    { name: 'Zoom Business', pct: 44 },
    { name: 'Canva Pro', pct: 38 },
  ],
};

const SPECS: Record<string, CompanySpec> = { c_acme: ACME, c_nova: NOVA };
const specOf = (companyId: string | null) => (companyId ? SPECS[companyId] : undefined);

const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
const parse = (d: string) => new Date(`${d}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(new Date(parse(d).getTime() + n * 86_400_000));

/** What the filters leave of a company: an offset on its numbers and the share of it that remains. */
interface Scope {
  spec: CompanySpec;
  team: TeamSpec | undefined;
  apps: AppSpec[];
  /** Percentage points to add to the company's figures. */
  offset: number;
  paidSeats: number;
  share: number;
}

function scopeOf(companyId: string | null, q: UsageQuery): Scope | null {
  const spec = specOf(companyId);
  if (!spec) return null;
  const team = q.dept ? spec.teams.find((t) => t.id === q.dept) : undefined;
  if (q.dept && !team) return { spec, team, apps: [], offset: 0, paidSeats: 0, share: 0 };
  const needle = q.app?.toLowerCase();
  const apps = needle ? spec.apps.filter((a) => a.name.toLowerCase().includes(needle)) : spec.apps;
  if (apps.length === 0) return { spec, team, apps, offset: 0, paidSeats: 0, share: 0 };

  const latest = spec.year[11]!;
  const appPct = needle ? apps.reduce((s, a) => s + a.pct, 0) / apps.length : latest;
  const teamPct = team ? team.pct : latest;
  const offset =
    needle && team ? (appPct + teamPct) / 2 - latest : needle ? appPct - latest : teamPct - latest;
  const teamShare = team ? team.people / spec.teams.reduce((s, t) => s + t.people, 0) : 1;
  const appShare = needle ? apps.length / spec.apps.length : 1;
  const share = teamShare * appShare;
  return {
    spec,
    team,
    apps,
    offset,
    paidSeats: Math.max(1, Math.round(spec.paidSeats * share)),
    share,
  };
}

function captionOf(values: number[], hasData: boolean) {
  if (!hasData || values.length === 0) return 'No usage recorded in this period yet.';
  const first = values[0]!;
  const last = values[values.length - 1]!;
  const move =
    last > first
      ? `Up from ${first}% to ${last}%.`
      : last < first
        ? `Down from ${first}% to ${last}%.`
        : `Steady at ${last}%.`;
  const gap = TARGET - last;
  const vs =
    gap > 0
      ? `Still ${gap} ${gap === 1 ? 'point' : 'points'} below target.`
      : gap < 0
        ? `${-gap} ${gap === -1 ? 'point' : 'points'} above target.`
        : 'On target.';
  return `${move} ${vs}`;
}

/** Dates and labels of a period, ending on MOCK_TODAY, like the API. */
function sample(period: UsagePeriod): {
  granularity: 'day' | 'month';
  points: { date: string; label: string; month: number; t: number }[];
} {
  const today = parse(MOCK_TODAY);
  if (period === '30d' || period === '90d') {
    const n = period === '30d' ? 30 : 90;
    return {
      granularity: 'day',
      points: Array.from({ length: n }, (_, i) => {
        const date = addDays(MOCK_TODAY, i - n + 1);
        const d = parse(date);
        // position in months before today (fractional), for interpolating the monthly figures
        return {
          date,
          label: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`,
          month: d.getUTCMonth(),
          t: (n - 1 - i) / 30.4,
        };
      }),
    };
  }
  const n = period === '6m' ? 6 : 12;
  return {
    granularity: 'month',
    points: Array.from({ length: n }, (_, i) => {
      const back = n - 1 - i;
      const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1));
      const end =
        back === 0
          ? MOCK_TODAY
          : iso(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)));
      return {
        date: end,
        label: MONTHS[first.getUTCMonth()]!,
        month: first.getUTCMonth(),
        t: back,
      };
    }),
  };
}

/** The company's seats in use `t` months before today (interpolated between month ends). */
function companyPctAt(spec: CompanySpec, t: number) {
  const idx = 11 - t;
  const lo = Math.max(0, Math.floor(idx));
  const hi = Math.min(11, Math.ceil(idx));
  const f = idx - lo;
  return spec.year[lo]! * (1 - f) + spec.year[hi]! * f;
}

export function usageTrendFor(companyId: string | null, q: UsageQuery): UsageTrend {
  const { granularity, points } = sample(q.period);
  const s = scopeOf(companyId, q);
  const out: UsagePoint[] = points.map((p) => {
    if (!s || s.share === 0)
      return { date: p.date, label: p.label, seatsUsedPct: 0, activeSeats: 0, paidSeats: 0 };
    const pct = clamp(companyPctAt(s.spec, p.t) + s.offset);
    return {
      date: p.date,
      label: p.label,
      seatsUsedPct: pct,
      activeSeats: Math.round((pct / 100) * s.paidSeats),
      paidSeats: s.paidSeats,
    };
  });
  const hasData = out.some((p) => p.activeSeats > 0);
  const boardView = s && !q.dept && !q.app && q.period === '6m' && s.spec.boardCaption;
  return {
    points: out,
    granularity,
    target: TARGET,
    caption: boardView
      ? s.spec.boardCaption!
      : captionOf(
          out.map((p) => p.seatsUsedPct),
          hasData,
        ),
    asOf: MOCK_TODAY,
  };
}

const ZERO_KPIS: UsageKpis = {
  peopleActive: 0,
  peopleActiveChangePct: null,
  seatsUsedPct: 0,
  target: TARGET,
  appsUnder50: 0,
  appsUnder50YearlyCost: { value: 0, formatted: formatINR(0) },
  appsPerPerson: 0,
  topTeam: null,
};

export function usageSummaryFor(companyId: string | null, q: UsageQuery): UsageSummary {
  const s = scopeOf(companyId, q);
  if (!s || s.share === 0) return { kpis: ZERO_KPIS, asOf: MOCK_TODAY };
  const { spec, team } = s;
  const under = s.apps.filter(
    (a) => clamp(a.pct + (team ? (team.pct - spec.year[11]!) / 2 : 0)) < 50,
  );
  const underCost = Math.round(
    spec.appsUnder50Cost *
      (q.app ? under.length / Math.max(1, spec.apps.filter((a) => a.pct < 50).length) : 1) *
      (team ? s.share / (q.app ? s.apps.length / spec.apps.length : 1) : 1),
  );
  const people = team ? Math.round(team.people * 0.96) : spec.peopleActive;
  const top = team ?? [...spec.teams].sort((a, b) => b.appsPerPerson - a.appsPerPerson)[0]!;
  const isBoard = !q.dept && !q.app;
  return {
    kpis: {
      peopleActive: q.app ? Math.round(people * Math.min(1, s.apps.length / 3)) : people,
      peopleActiveChangePct: spec.changePct,
      seatsUsedPct: clamp(spec.year[11]! + s.offset),
      target: TARGET,
      appsUnder50: isBoard ? spec.appsUnder50 : under.length,
      appsUnder50YearlyCost: { value: underCost, formatted: formatINR(underCost) },
      appsPerPerson: team ? team.appsPerPerson : spec.appsPerPerson,
      topTeam: { name: top.team, appsPerPerson: top.appsPerPerson },
    },
    asOf: MOCK_TODAY,
  };
}

/** Every team (the page asks without a team, so the bars stay whole). */
export function usageByTeamFor(companyId: string | null, q: UsageQuery): { items: TeamUsage[] } {
  const s = scopeOf(companyId, { ...q, dept: undefined });
  if (!s || s.share === 0) return { items: [] };
  const appShift = q.app ? s.offset : 0;
  const latest = s.spec.year[11]!;
  // a period's figure is its average, like the API
  const { points } = sample(q.period);
  const avgShift =
    points.reduce((sum, p) => sum + companyPctAt(s.spec, p.t), 0) / points.length - latest;
  const periodShift =
    q.period === '6m'
      ? 0
      : avgShift -
        (sample('6m').points.reduce((sum, p) => sum + companyPctAt(s.spec, p.t), 0) / 6 - latest);
  const items = s.spec.teams
    .filter((t) => !q.dept || t.id === q.dept)
    .map((t) => {
      const usedPct = clamp(t.pct + (q.app ? appShift / 2 : 0) + periodShift);
      const paidSeats = Math.round(t.people * t.appsPerPerson * (q.app ? s.share : 1));
      const cost = Math.round(t.cost * (q.app ? s.share : 1));
      return {
        departmentId: t.id,
        team: t.team,
        people: t.people,
        yearlyCost: { value: cost, formatted: formatINR(cost) },
        usedPct,
        activeSeats: Math.round((usedPct / 100) * paidSeats),
        paidSeats,
      };
    })
    .sort((a, b) => b.usedPct - a.usedPct || a.team.localeCompare(b.team));
  return { items };
}

function subscriptionIdOf(companyId: string | null, name: string, index: number) {
  const subs = subscriptionsFor(companyId);
  const first = name.split(' ')[0]!.toLowerCase();
  const hit =
    subs.find((x) => x.name === name) ?? subs.find((x) => x.name.toLowerCase().startsWith(first));
  return hit?.id ?? `${companyId ?? 'x'}_usage_${index + 1}`;
}

export function usageAppsFor(
  companyId: string | null,
  q: UsageQuery,
  order: UsageOrder,
  limit: number,
): { items: AppUsage[] } {
  const s = scopeOf(companyId, q);
  if (!s || s.share === 0) return { items: [] };
  const teamShift = s.team ? (s.team.pct - s.spec.year[11]!) / 2 : 0;
  const items = s.apps
    .map((a) => {
      const usedPct = clamp(a.pct + teamShift);
      const paidSeats = Math.max(
        1,
        Math.round((s.spec.paidSeats / s.spec.apps.length) * (s.team ? s.share : 1)),
      );
      return {
        subscriptionId: subscriptionIdOf(companyId, a.name, s.spec.apps.indexOf(a)),
        app: a.name,
        usedPct,
        activeSeats: Math.round((usedPct / 100) * paidSeats),
        paidSeats,
        ideaId: a.idea ?? null,
      };
    })
    .sort(
      (x, y) =>
        (order === 'asc' ? x.usedPct - y.usedPct : y.usedPct - x.usedPct) ||
        x.app.localeCompare(y.app),
    )
    .slice(0, limit);
  return { items };
}

/** Imports: no store of events in the mock; counts what would be matched. */
export function importUsageMock(events: { email?: unknown; app?: unknown; day?: unknown }[]) {
  const ok = events.filter(
    (e) => typeof e.email === 'string' && typeof e.app === 'string' && typeof e.day === 'string',
  );
  return {
    received: events.length,
    stored: ok.length,
    unmatched: events.length - ok.length,
    refreshed: true,
  };
}

/** Nothing is kept between requests; here for resetMockDb symmetry. */
export function resetUsageMock() {}
