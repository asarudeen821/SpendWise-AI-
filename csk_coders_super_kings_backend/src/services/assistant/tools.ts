import { z } from 'zod';
import { formatInr } from '../../lib/money';
import type { TenantDb } from '../../lib/tenant';
import { App, AppSeat, Connector, Contract, Department, Employee, Saving, Vendor } from '../../models';
import type { AnswerRow } from '../../models/AssistantMessage';
import { SAVING_TYPES } from '../../models/Saving';
import { overview } from '../overview.service';
import { ago, formatDay, plural } from './format';

/*
 * Ask SpendWise's READ-ONLY tools. Every query runs through TenantDb so only one company's
 * documents are visible. No tool takes a company id, writes anything, or returns e-mail addresses.
 * Each tool returns:
 *   forModel - a small JSON summary the language model may read (<= 10 rows)
 *   display  - what the screen shows under the answer (table rows, "based on", links)
 *   answer   - a plain-English templated answer, used when no model is available
 */

/** Screens an answer can link to (URL segment under /m/:slug/). */
export type Screen =
  | 'overview' | 'subscriptions' | 'applications' | 'licences' | 'people' | 'usage'
  | 'recommendations' | 'renewals' | 'contracts';

export interface ToolContext {
  db: TenantDb;
  company: { name: string; slug: string };
}

export interface ToolDisplay {
  rows: AnswerRow[];
  basis: string | null;
  sources: { label: string; screen: Screen }[];
  suggestions: string[];
}

export interface ToolOutput {
  forModel: Record<string, unknown>;
  display: ToolDisplay;
  answer: string;
}

interface ToolDef<A extends z.ZodType> {
  name: string;
  description: string;
  /** JSON Schema (the subset both Gemini and Groq accept). */
  parameters: Record<string, unknown>;
  args: A;
  run(ctx: ToolContext, args: z.infer<A>): Promise<ToolOutput>;
}

const define = <A extends z.ZodType>(t: ToolDef<A>) => t;

const money = (n: number) => ({ value: Math.round(n), valueFormatted: formatInr(Math.round(n)) });
const MAX_MODEL_ROWS = 10;
const DAY_MS = 86_400_000;
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** When usage data was last synced, for "Based on: … synced 2 hours ago". */
async function lastSync(db: TenantDb): Promise<Date | null> {
  const row = await Connector.findOne(db.scope({ status: 'CONNECTED', lastSyncAt: { $ne: null } }))
    .sort({ lastSyncAt: -1 })
    .select('lastSyncAt');
  return row?.lastSyncAt ? new Date(row.lastSyncAt) : null;
}

export const BOARD_FOLLOW_UPS = [
  'What software are we paying for?',
  'Who is using Adobe Creative Cloud?',
  'What is renewing in the next 60 days?',
  'How much can we save?',
];

// ---------------------------------------------------------------------------------------------

const getSpendSummary = define({
  name: 'getSpendSummary',
  description:
    "The company's totals: yearly software spend, number of apps, vendors and people, how many licence seats are used, and savings found.",
  parameters: { type: 'object', properties: {} },
  args: z.object({}).loose(),
  async run({ db, company }) {
    const o = await overview(db);
    const facts = {
      company: company.name,
      annualSpend: o.spendFormatted,
      apps: o.apps,
      vendors: o.vendors,
      people: o.people,
      seatsPurchased: o.seats.purchased,
      seatsUsedPct: o.seats.utilisationPct,
      savingsFound: o.savings.foundFormatted,
    };
    return {
      forModel: facts,
      display: {
        rows: [
          { label: 'Yearly software spend', ...money(o.spend) },
          { label: 'Apps', value: o.apps, valueFormatted: o.apps.toLocaleString('en-IN') },
          { label: 'Vendors', value: o.vendors, valueFormatted: o.vendors.toLocaleString('en-IN') },
          { label: 'Seats in use', detail: `of ${o.seats.purchased.toLocaleString('en-IN')}`, value: o.seats.utilisationPct, valueFormatted: `${o.seats.utilisationPct}%` },
          { label: 'Savings found', ...money(o.savings.found) },
        ],
        basis: 'apps, seats and savings in SpendWise',
        sources: [{ label: 'See overview', screen: 'overview' }],
        suggestions: ['What software are we paying for?', 'How much can we save?', 'Are we paying for licences nobody uses?'],
      },
      answer:
        `${company.name} pays ${o.spendFormatted} a year for ${plural(o.apps, 'app')} from ${plural(o.vendors, 'vendor')}. ` +
        `${o.seats.utilisationPct}% of ${o.seats.purchased.toLocaleString('en-IN')} seats are in use, and SpendWise has found ${o.savings.foundFormatted} of savings.`,
    };
  },
});

// ---------------------------------------------------------------------------------------------

const listSubscriptionsArgs = z.object({
  q: z.string().trim().max(80).optional(),
  category: z.string().trim().max(60).optional(),
  status: z.enum(['ACTIVE', 'TRIAL', 'RETIRED']).optional(),
  sort: z.enum(['cost', 'name', 'renewal']).default('cost'),
  limit: z.coerce.number().int().min(1).max(MAX_MODEL_ROWS).default(5),
}).loose();

const listSubscriptions = define({
  name: 'listSubscriptions',
  description:
    'Apps the company pays for, with yearly cost, seats and renewal date. Filter by app or vendor name (q), category or status. Retired apps are left out unless status is RETIRED.',
  parameters: {
    type: 'object',
    properties: {
      q: { type: 'string', description: 'Part of an app or vendor name, e.g. "Zoom"' },
      category: { type: 'string', description: 'e.g. Collaboration, CRM, Engineering, Design, Security' },
      status: { type: 'string', enum: ['ACTIVE', 'TRIAL', 'RETIRED'] },
      sort: { type: 'string', enum: ['cost', 'name', 'renewal'] },
      limit: { type: 'integer', description: 'How many apps to list, 1-10' },
    },
  },
  args: listSubscriptionsArgs,
  async run({ db, company }, a) {
    const [allApps, vendors] = await Promise.all([
      App.find(
        db.scope({
          status: a.status ?? { $ne: 'RETIRED' },
          ...(a.category ? { category: { $regex: `^${escapeRegex(a.category)}$`, $options: 'i' } } : {}),
        }),
      ).select('name vendorId category status annualCost seatsPurchased seatsUsed renewalDate'),
      Vendor.find(db.scope({})).select('name'),
    ]);
    const vendorNames = new Map(vendors.map((v) => [v.id, v.name]));
    const qLower = a.q?.toLowerCase();

    const matched = allApps
      .map((app) => ({
        name: app.name,
        vendor: app.vendorId ? (vendorNames.get(app.vendorId) ?? null) : null,
        category: app.category,
        status: app.status,
        cost: Number(app.annualCost),
        seats_purchased: app.seatsPurchased,
        seats_used: app.seatsUsed,
        renewal_date: app.renewalDate,
      }))
      .filter((r) => !qLower || r.name.toLowerCase().includes(qLower) || (r.vendor?.toLowerCase().includes(qLower) ?? false));

    matched.sort((x, y) => {
      if (a.sort === 'cost') return y.cost - x.cost || x.name.localeCompare(y.name);
      if (a.sort === 'name') return x.name.localeCompare(y.name);
      if (x.renewal_date && y.renewal_date) return x.renewal_date.localeCompare(y.renewal_date) || x.name.localeCompare(y.name);
      if (x.renewal_date) return -1;
      if (y.renewal_date) return 1;
      return x.name.localeCompare(y.name);
    });

    const total = matched.length;
    const totalCost = matched.reduce((s, r) => s + r.cost, 0);
    const rows = matched.slice(0, a.limit);

    const display: ToolDisplay = {
      rows: rows.map((r) => ({ label: r.name, detail: `${plural(r.seats_purchased, 'seat')}`, ...money(r.cost) })),
      basis: 'subscriptions and their yearly cost in SpendWise',
      sources: [{ label: 'See subscriptions', screen: 'subscriptions' }],
      suggestions: ['What is renewing in the next 60 days?', 'Are we paying for licences nobody uses?'],
    };
    const answer = total === 0
      ? a.q
        ? `I couldn't find an app called "${a.q}" in ${company.name}.`
        : `${company.name} has no subscriptions that match.`
      : `${company.name} pays for ${plural(total, 'subscription')} costing ${formatInr(totalCost)} a year${a.q ? ` matching "${a.q}"` : ''}. ${rows.length > 1 ? 'The biggest:' : ''}`.trim();
    return {
      forModel: {
        matching: total,
        totalYearlyCost: formatInr(totalCost),
        apps: rows.map((r) => ({
          name: r.name, vendor: r.vendor, category: r.category, status: r.status, yearlyCost: formatInr(r.cost),
          seatsPurchased: r.seats_purchased, seatsUsed: r.seats_used, renews: formatDay(r.renewal_date),
        })),
      },
      display,
      answer,
    };
  },
});

// ---------------------------------------------------------------------------------------------

const getRenewals = define({
  name: 'getRenewals',
  description: 'Apps and contracts that renew or end within the next N days (default 60), soonest first, with yearly cost.',
  parameters: {
    type: 'object',
    properties: { days: { type: 'integer', description: 'Look-ahead window in days, 1-365. "This month" is about 30.' } },
  },
  args: z.object({ days: z.coerce.number().int().min(1).max(365).default(60) }).loose(),
  async run({ db, company }, { days }) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const endIso = new Date(Date.parse(`${todayIso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

    const [apps, contracts, vendors] = await Promise.all([
      App.find(db.scope({ status: { $ne: 'RETIRED' } })).select('name renewalDate annualCost'),
      Contract.find(db.scope({})).select('appId vendorId endDate value autoRenew'),
      Vendor.find(db.scope({})).select('name'),
    ]);
    const vendorNames = new Map(vendors.map((v) => [v.id, v.name]));
    const latestContractByApp = new Map<string, Contract>();
    for (const c of contracts) {
      if (!c.appId) continue;
      const prev = latestContractByApp.get(c.appId);
      if (!prev || c.endDate > prev.endDate) latestContractByApp.set(c.appId, c);
    }

    const rows: { name: string; date: string; cost: number; auto_renew: boolean | null; kind: string }[] = [];
    for (const a of apps) {
      if (!a.renewalDate || a.renewalDate < todayIso || a.renewalDate > endIso) continue;
      const c = latestContractByApp.get(a.id);
      rows.push({ name: a.name, date: a.renewalDate, cost: Number(a.annualCost), auto_renew: c?.autoRenew ?? null, kind: 'app' });
    }
    for (const c of contracts) {
      if (c.appId !== null || c.endDate < todayIso || c.endDate > endIso) continue;
      const vName = vendorNames.get(c.vendorId);
      if (!vName) continue;
      rows.push({ name: `${vName} contract`, date: c.endDate, cost: Number(c.value), auto_renew: c.autoRenew, kind: 'contract' });
    }
    rows.sort((x, y) => x.date.localeCompare(y.date) || x.name.localeCompare(y.name));

    const total = rows.reduce((s, r) => s + r.cost, 0);
    const autoRenewing = rows.filter((r) => r.auto_renew).length;
    return {
      forModel: {
        windowDays: days,
        renewing: rows.length,
        totalYearlyCost: formatInr(total),
        autoRenewing,
        items: rows.slice(0, MAX_MODEL_ROWS).map((r) => ({
          name: r.name, renews: formatDay(r.date), yearlyCost: formatInr(r.cost), autoRenews: r.auto_renew ?? false,
        })),
      },
      display: {
        rows: rows.slice(0, 5).map((r) => ({ label: r.name, detail: `renews ${formatDay(r.date)}`, ...money(r.cost) })),
        basis: 'renewal dates of apps and contracts',
        sources: [{ label: 'See renewals', screen: 'renewals' }],
        suggestions: ['Are we paying for licences nobody uses?', 'How much can we save?'],
      },
      answer: rows.length === 0
        ? `Nothing in ${company.name} renews in the next ${days} days.`
        : `${plural(rows.length, 'app')} renew${rows.length === 1 ? 's' : ''} in the next ${days} days, worth ${formatInr(total)} a year` +
          `${autoRenewing ? ` (${autoRenewing} renew automatically)` : ''}. ${rows.length > 1 ? 'The soonest:' : ''}`.trimEnd(),
    };
  },
});

// ---------------------------------------------------------------------------------------------

const findLeaversWithSeats = define({
  name: 'findLeaversWithSeats',
  description: 'People who have left the company but still hold paid app seats, with the seats and what they cost a year.',
  parameters: { type: 'object', properties: {} },
  args: z.object({}).loose(),
  async run({ db, company }) {
    const [leavers, seatDocs, appDocs, depts] = await Promise.all([
      Employee.find(db.scope({ status: 'INACTIVE' })).select('name leftOn leftAt departmentId'),
      db.find(AppSeat, {}),
      App.find(db.scope({ status: { $ne: 'RETIRED' } })).select('name seatsPurchased annualCost'),
      Department.find(db.scope({})).select('name'),
    ]);
    const leaverById = new Map(leavers.map((e) => [e.id, e]));
    const appById = new Map(appDocs.map((a) => [a.id, a]));
    const deptNames = new Map(depts.map((d) => [d.id, d.name]));

    const grouped = new Map<string, { name: string; left_on: string | null; team: string | null; seats: number; cost: number; appNames: string[] }>();
    for (const s of seatDocs) {
      const emp = leaverById.get(s.employeeId);
      const app = appById.get(s.appId);
      if (!emp || !app) continue;
      let cur = grouped.get(emp.id);
      if (!cur) {
        cur = {
          name: emp.name,
          left_on: emp.leftOn ?? emp.leftAt ?? null,
          team: emp.departmentId ? (deptNames.get(emp.departmentId) ?? null) : null,
          seats: 0,
          cost: 0,
          appNames: [],
        };
        grouped.set(emp.id, cur);
      }
      cur.seats += 1;
      cur.cost += app.seatsPurchased > 0 ? Number(app.annualCost) / app.seatsPurchased : 0;
      cur.appNames.push(app.name);
    }

    const rows = [...grouped.values()]
      .map((r) => ({ ...r, apps: [...r.appNames].sort((a, b) => a.localeCompare(b)).join(', ') }))
      .sort((x, y) => y.seats - x.seats || y.cost - x.cost || x.name.localeCompare(y.name));

    const seats = rows.reduce((s, r) => s + r.seats, 0);
    const cost = rows.reduce((s, r) => s + r.cost, 0);
    return {
      // Names are needed to act on this; e-mail addresses are not, so they are never read.
      forModel: {
        leaversWithSeats: rows.length,
        seats,
        yearlyCost: formatInr(cost),
        people: rows.slice(0, MAX_MODEL_ROWS).map((r) => ({
          name: r.name, team: r.team, leftOn: formatDay(r.left_on), seats: r.seats, apps: r.apps, yearlyCost: formatInr(r.cost),
        })),
      },
      display: {
        rows: rows.slice(0, 5).map((r) => ({
          label: r.name, detail: r.left_on ? `left ${formatDay(r.left_on)}` : 'left', value: r.seats, valueFormatted: plural(r.seats, 'seat'),
        })),
        basis: 'people marked as left, and the app seats still assigned to them',
        sources: [{ label: 'See people', screen: 'people' }],
        suggestions: ['Are we paying for licences nobody uses?', 'What is renewing in the next 60 days?'],
      },
      answer: rows.length === 0
        ? `No. Nobody who has left ${company.name} still holds a paid seat.`
        : `${plural(rows.length, 'person', 'people')} who left still ${rows.length === 1 ? 'has' : 'have'} ${plural(seats, 'paid seat')}` +
          `${rows.length > 1 ? ' between them' : ''}, costing ${formatInr(cost)} a year. ${rows.length > 1 ? 'The most:' : ''}`.trimEnd(),
    };
  },
});

// ---------------------------------------------------------------------------------------------

const findUnusedSeats = define({
  name: 'findUnusedSeats',
  description:
    'Licence seats nobody has signed in to for N days (default 90), grouped by app, with what those seats cost a year. Use for "licences nobody uses", idle or unused seats.',
  parameters: {
    type: 'object',
    properties: { days: { type: 'integer', description: 'Days without a sign-in, 30-180' } },
  },
  args: z.object({ days: z.coerce.number().int().min(30).max(180).default(90) }).loose(),
  async run({ db, company }, { days }) {
    const cutoffMs = Date.now() - days * DAY_MS;
    const [seatDocs, appDocs, distinctTracked] = await Promise.all([
      db.find(AppSeat, {}),
      App.find(db.scope({ status: { $ne: 'RETIRED' } })).select('name seatsPurchased annualCost'),
      AppSeat.distinct('appId', db.scope({})),
    ]);
    const appById = new Map(appDocs.map((a) => [a.id, a]));
    const byApp = new Map<string, { name: string; seats: number; per_seat: number }>();

    for (const s of seatDocs) {
      const app = appById.get(s.appId);
      if (!app) continue;
      if (s.lastActiveAt && s.lastActiveAt.getTime() >= cutoffMs) continue;
      let cur = byApp.get(app.id);
      if (!cur) {
        cur = {
          name: app.name,
          seats: 0,
          per_seat: app.seatsPurchased > 0 ? Number(app.annualCost) / app.seatsPurchased : 0,
        };
        byApp.set(app.id, cur);
      }
      cur.seats += 1;
    }

    const apps = [...byApp.values()]
      .map((r) => ({ name: r.name, seats: r.seats, cost: r.seats * r.per_seat }))
      .sort((x, y) => y.cost - x.cost || y.seats - x.seats);
    const seats = apps.reduce((s, r) => s + r.seats, 0);
    const cost = apps.reduce((s, r) => s + r.cost, 0);

    const synced = await lastSync(db);
    const basis = `vendor usage reports for ${plural(distinctTracked.length, 'app')}${synced ? `, synced ${ago(synced)}` : ''}`;

    return {
      forModel: {
        daysWithoutSignIn: days,
        unusedSeats: seats,
        yearlyCost: formatInr(cost),
        apps: apps.slice(0, MAX_MODEL_ROWS).map((r) => ({ name: r.name, seats: r.seats, yearlyCost: formatInr(r.cost) })),
      },
      display: {
        rows: apps.slice(0, 3).map((r) => ({ label: r.name, detail: plural(r.seats, 'seat'), ...money(r.cost) })),
        basis,
        sources: [{ label: 'See savings ideas', screen: 'recommendations' }],
        suggestions: BOARD_FOLLOW_UPS,
      },
      answer: seats === 0
        ? `No. Every seat in ${company.name} was used in the last ${days} days.`
        : `Yes. ${plural(seats, 'seat')} had no sign-in for ${days} days. They cost ${formatInr(Math.round(cost))} a year.${apps.length > 1 ? ' The biggest:' : ''}`,
    };
  },
});

// ---------------------------------------------------------------------------------------------

const TYPE_LABEL: Record<(typeof SAVING_TYPES)[number], string> = {
  UNUSED_SEATS: 'unused seats',
  DUPLICATE_APP: 'duplicate apps',
  RENEWAL_NEGOTIATION: 'renewal negotiation',
  DOWNGRADE_PLAN: 'plan downgrades',
  CONSOLIDATE: 'apps to move to an approved one',
};

const getRecommendations = define({
  name: 'getRecommendations',
  description:
    'Open savings ideas found by SpendWise, largest first, optionally of one type: UNUSED_SEATS, DUPLICATE_APP, RENEWAL_NEGOTIATION, DOWNGRADE_PLAN, CONSOLIDATE.',
  parameters: {
    type: 'object',
    properties: { type: { type: 'string', enum: [...SAVING_TYPES] } },
  },
  args: z.object({ type: z.enum(SAVING_TYPES).optional() }).loose(),
  async run({ db, company }, { type }) {
    const savings = await Saving.find(db.scope({ status: 'OPEN', ...(type ? { type } : {}) }))
      .sort({ amount: -1, title: 1 });
    const appIds = [...new Set(savings.map((s) => s.appId).filter((x): x is string => !!x))];
    const apps = appIds.length ? await App.find(db.scope({ _id: { $in: appIds } })).select('name') : [];
    const appNames = new Map(apps.map((a) => [a.id, a.name]));
    const rows = savings.map((s) => ({
      title: s.title,
      type: s.type,
      amount: Number(s.amount),
      app: s.appId ? (appNames.get(s.appId) ?? null) : null,
    }));

    const total = rows.reduce((s, r) => s + r.amount, 0);
    const kind = type ? `${TYPE_LABEL[type]} ` : '';
    return {
      forModel: {
        openIdeas: rows.length,
        type: type ?? 'all',
        yearlySaving: formatInr(total),
        ideas: rows.slice(0, MAX_MODEL_ROWS).map((r) => ({ title: r.title, type: r.type, app: r.app, yearlySaving: formatInr(r.amount) })),
      },
      display: {
        rows: rows.slice(0, 5).map((r) => ({ label: r.title, ...money(r.amount) })),
        basis: `${plural(rows.length, `open ${kind}savings idea`)}`,
        sources: [{ label: 'See savings ideas', screen: 'recommendations' }],
        suggestions: ['Are we paying for licences nobody uses?', 'Who left but still has seats?', 'What is renewing in the next 60 days?'],
      },
      answer: rows.length === 0
        ? `There are no open ${kind}savings ideas for ${company.name} right now.`
        : `There ${rows.length === 1 ? 'is' : 'are'} ${plural(rows.length, `open ${kind}savings idea`)} worth ${formatInr(total)} a year.${rows.length > 1 ? ' The largest:' : ''}`,
    };
  },
});

// ---------------------------------------------------------------------------------------------

const getUsageArgs = z.object({
  app: z.string().trim().min(1).max(80).optional(),
  team: z.string().trim().min(1).max(60).optional(),
}).loose();

/** Try the whole name, then its longest word, so "Adobe Creative Cloud" still finds "Adobe". */
function nameCandidates(name: string): string[] {
  const words = name.split(/\s+/).filter((w) => w.length >= 3).sort((a, b) => b.length - a.length);
  return [...new Set([name, ...words])];
}

const getUsage = define({
  name: 'getUsage',
  description:
    'How much seats are really used. With app: that app\'s seats and active users by team. With team (department): the apps that team uses. With neither: usage by team.',
  parameters: {
    type: 'object',
    properties: {
      app: { type: 'string', description: 'App name, e.g. "Slack"' },
      team: { type: 'string', description: 'Department, e.g. "Engineering"' },
    },
  },
  args: getUsageArgs,
  async run({ db, company }, a) {
    const sources: ToolDisplay['sources'] = [{ label: 'See usage analytics', screen: 'usage' }];
    const activeCutoffMs = Date.now() - 30 * DAY_MS;

    if (a.app) {
      let app: App | null = null;
      for (const candidate of nameCandidates(a.app)) {
        app = await App.findOne(db.scope({ status: { $ne: 'RETIRED' }, name: { $regex: escapeRegex(candidate), $options: 'i' } }))
          .sort({ annualCost: -1 });
        if (app) break;
      }
      if (!app) {
        return {
          forModel: { found: false, app: a.app },
          display: { rows: [], basis: null, sources: [{ label: 'See applications', screen: 'applications' }], suggestions: ['What software are we paying for?'] },
          answer: `I couldn't find an app called "${a.app}" in ${company.name}.`,
        };
      }
      const [seatDocs, employees, depts] = await Promise.all([
        db.find(AppSeat, { appId: app.id }),
        Employee.find(db.scope({})).select('departmentId'),
        Department.find(db.scope({})).select('name'),
      ]);
      const empDept = new Map(employees.map((e) => [e.id, e.departmentId]));
      const deptNames = new Map(depts.map((d) => [d.id, d.name]));
      const byTeam = new Map<string | null, { team: string | null; seats: number; active30: number }>();

      for (const s of seatDocs) {
        if (!empDept.has(s.employeeId)) continue;
        const dId = empDept.get(s.employeeId);
        const tName = dId ? (deptNames.get(dId) ?? null) : null;
        const cur = byTeam.get(tName) ?? { team: tName, seats: 0, active30: 0 };
        cur.seats += 1;
        if (s.lastActiveAt && s.lastActiveAt.getTime() > activeCutoffMs) cur.active30 += 1;
        byTeam.set(tName, cur);
      }
      const teams = [...byTeam.values()].sort((x, y) => y.seats - x.seats);
      const active30 = teams.reduce((s, t) => s + t.active30, 0);
      return {
        forModel: {
          app: app.name, seatsPurchased: app.seatsPurchased, seatsAssigned: app.seatsUsed, activeLast30Days: active30,
          byTeam: teams.slice(0, MAX_MODEL_ROWS).map((t) => ({ team: t.team ?? 'No team', seats: t.seats, activeLast30Days: t.active30 })),
        },
        display: {
          rows: teams.slice(0, 5).map((t) => ({
            label: t.team ?? 'No team', detail: plural(t.seats, 'seat'), value: t.active30, valueFormatted: `${t.active30.toLocaleString('en-IN')} active`,
          })),
          basis: 'seat sign-ins in the last 30 days',
          sources,
          suggestions: ['Are we paying for licences nobody uses?', 'What software are we paying for?'],
        },
        answer:
          `${app.name}: ${app.seatsUsed.toLocaleString('en-IN')} of ${plural(app.seatsPurchased, 'seat')} are assigned, ` +
          `and ${active30.toLocaleString('en-IN')} were used in the last 30 days.${teams.length ? ' By team:' : ''}`,
      };
    }

    if (a.team) {
      const [depts, employees, seatDocs, appDocs] = await Promise.all([
        Department.find(db.scope({ name: { $regex: escapeRegex(a.team), $options: 'i' } })).select('name'),
        Employee.find(db.scope({})).select('departmentId'),
        db.find(AppSeat, {}),
        App.find(db.scope({ status: { $ne: 'RETIRED' } })).select('name'),
      ]);
      const deptById = new Map(depts.map((d) => [d.id, d.name]));
      const appById = new Map(appDocs.map((ap) => [ap.id, ap.name]));
      const empTeam = new Map<string, string>();
      for (const e of employees) {
        if (e.departmentId && deptById.has(e.departmentId)) empTeam.set(e.id, deptById.get(e.departmentId)!);
      }

      const byKey = new Map<string, { team: string; name: string; seats: number; active30: number }>();
      for (const s of seatDocs) {
        const team = empTeam.get(s.employeeId);
        const name = appById.get(s.appId);
        if (!team || !name) continue;
        const k = `${team}|${name}`;
        const cur = byKey.get(k) ?? { team, name, seats: 0, active30: 0 };
        cur.seats += 1;
        if (s.lastActiveAt && s.lastActiveAt.getTime() > activeCutoffMs) cur.active30 += 1;
        byKey.set(k, cur);
      }
      const apps = [...byKey.values()].sort((x, y) => y.seats - x.seats || x.name.localeCompare(y.name)).slice(0, 10);
      if (apps.length === 0) {
        return {
          forModel: { found: false, team: a.team },
          display: { rows: [], basis: null, sources, suggestions: ['What software are we paying for?'] },
          answer: `I couldn't find a team called "${a.team}" with app seats in ${company.name}.`,
        };
      }
      const team = apps[0].team;
      return {
        forModel: { team, apps: apps.map((r) => ({ app: r.name, seats: r.seats, activeLast30Days: r.active30 })) },
        display: {
          rows: apps.slice(0, 5).map((r) => ({
            label: r.name, detail: plural(r.seats, 'seat'), value: r.active30, valueFormatted: `${r.active30.toLocaleString('en-IN')} active`,
          })),
          basis: `seats held by the ${team} team`,
          sources,
          suggestions: ['Are we paying for licences nobody uses?', 'Who left but still has seats?'],
        },
        answer: `The ${team} team uses ${plural(apps.length, 'app')}${apps.length === 10 ? ' or more' : ''}. The most seats:`,
      };
    }

    const [seatDocs, employees, depts] = await Promise.all([
      db.find(AppSeat, {}),
      Employee.find(db.scope({})).select('departmentId'),
      Department.find(db.scope({})).select('name'),
    ]);
    const empDept = new Map(employees.map((e) => [e.id, e.departmentId]));
    const deptNames = new Map(depts.map((d) => [d.id, d.name]));
    const byTeam = new Map<string | null, { team: string | null; seats: number; active30: number }>();
    for (const s of seatDocs) {
      if (!empDept.has(s.employeeId)) continue;
      const dId = empDept.get(s.employeeId);
      const tName = dId ? (deptNames.get(dId) ?? null) : null;
      const cur = byTeam.get(tName) ?? { team: tName, seats: 0, active30: 0 };
      cur.seats += 1;
      if (s.lastActiveAt && s.lastActiveAt.getTime() > activeCutoffMs) cur.active30 += 1;
      byTeam.set(tName, cur);
    }
    const teams = [...byTeam.values()].sort((x, y) => y.seats - x.seats);
    const seats = teams.reduce((s, t) => s + t.seats, 0);
    const active = teams.reduce((s, t) => s + t.active30, 0);
    const pct = seats ? Math.round((active / seats) * 100) : 0;
    return {
      forModel: {
        seatsAssigned: seats, activeLast30Days: active, activePct: pct,
        byTeam: teams.slice(0, MAX_MODEL_ROWS).map((t) => ({ team: t.team ?? 'No team', seats: t.seats, activeLast30Days: t.active30 })),
      },
      display: {
        rows: teams.slice(0, 5).map((t) => ({
          label: t.team ?? 'No team', detail: plural(t.seats, 'seat'), value: t.active30, valueFormatted: `${t.active30.toLocaleString('en-IN')} active`,
        })),
        basis: 'seat sign-ins in the last 30 days',
        sources,
        suggestions: ['Are we paying for licences nobody uses?', 'Who left but still has seats?'],
      },
      answer: `${pct}% of ${plural(seats, 'assigned seat')} in ${company.name} were used in the last 30 days. By team:`,
    };
  },
});

// ---------------------------------------------------------------------------------------------

export const TOOLS = {
  getSpendSummary,
  listSubscriptions,
  getRenewals,
  findLeaversWithSeats,
  findUnusedSeats,
  getRecommendations,
  getUsage,
} as const;

export type ToolName = keyof typeof TOOLS;
export const TOOL_NAMES = Object.keys(TOOLS) as ToolName[];
export const isToolName = (n: string): n is ToolName => n in TOOLS;

/** Declarations for the model: name, description and JSON Schema parameters. */
export const TOOL_DECLARATIONS = TOOL_NAMES.map((n) => ({
  name: n,
  description: TOOLS[n].description,
  parameters: TOOLS[n].parameters,
}));

/** Validate the model's arguments and run one tool. Bad arguments come back as an error for the model. */
export async function runTool(
  ctx: ToolContext,
  name: string,
  rawArgs: unknown,
): Promise<{ ok: true; output: ToolOutput } | { ok: false; error: string }> {
  if (!isToolName(name)) return { ok: false, error: `Unknown tool ${name}` };
  const tool = TOOLS[name] as ToolDef<z.ZodType>;
  const parsed = tool.args.safeParse(rawArgs ?? {});
  if (!parsed.success) return { ok: false, error: `Invalid arguments: ${parsed.error.issues.map((i) => i.message).join('; ')}` };
  return { ok: true, output: await tool.run(ctx, parsed.data) };
}

/** Screen links as paths for this company. */
export const toHref = (slug: string, screen: Screen) => `/m/${encodeURIComponent(slug)}/${screen}`;
