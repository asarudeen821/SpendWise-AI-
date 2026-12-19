import { delay, http, HttpResponse } from 'msw';
import type { Role } from '@/api/auth';
import type {
  AlertRule,
  Anomaly,
  AnomalyList,
  AnomalyStatus,
  PilotMetric,
  PilotReport,
  ReportFormat,
  ReportRun,
  ReportWhat,
  ScheduledReport,
  ScheduledReportList,
} from '@/api/reports';
import { env } from '@/lib/env';
import { formatINR } from '@/lib/formatINR';
import { mockPdf } from './contractsData';
import { mockAccounts } from './data';
import { stagesNow } from './executionData';

/*
 * Reports & alerts for Acme: the Design, Sales and IT pilot (1 Sep → 30 Nov), six findings to check,
 * nine alerts and four reports sent by email. Savings found, applied and realised come from the
 * Execution mock, so verifying a task there changes the pilot summary here.
 * Nova Retail has not run a pilot yet (404), so its page shows that empty state.
 */

const lag = (ms = 300) => delay(env.isTest ? 0 : ms);
/** The backend's error body: { error: { code, message, fields? } }. */
const apiError = (status: number, code: string, message: string, fields?: Record<string, string>) =>
  HttpResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status });

const ACME = 'c_acme';
const DAY = 24 * 3600 * 1000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();

// ---- Who is asking ----------------------------------------------------------------------------

type Access = { companyId: string; role: string; userId: string; name: string; email: string };

/** The signed-in person and their role in the company sent as X-Merchant-Id. */
function accessOf(request: Request): Access | Response {
  const token = request.headers.get('Authorization') ?? '';
  if (!token.startsWith('Bearer mock-access.')) {
    return apiError(401, 'UNAUTHORIZED', 'Not signed in');
  }
  const companyId = request.headers.get('X-Merchant-Id');
  if (!companyId) return apiError(400, 'NO_COMPANY', 'Pick a company first');
  let email = '';
  try {
    email = atob(token.split('.')[1] ?? '');
  } catch {
    email = '';
  }
  const account = mockAccounts[email];
  const membership = account?.memberships.find((m) => m.companyId === companyId);
  return {
    companyId,
    // People added in the mock (sign-up, onboarding) are owners of the company they made
    role: membership?.role ?? 'OWNER',
    userId: account?.user.id ?? 'u_you',
    name: account?.user.name ?? 'You',
    email: email || 'you@company.example',
  };
}

const may = (role: string, roles: string[]) => roles.includes(role);
const CHECKERS = ['OWNER', 'ADMIN', 'FINANCE', 'PROCUREMENT'];
const ALERT_ADMINS = ['OWNER', 'ADMIN'];
const REPORT_MAKERS = ['OWNER', 'ADMIN', 'FINANCE'];

// ---- Pilot ------------------------------------------------------------------------------------

const SPEND_BEFORE = 1_02_00_000;

function pilotFor(companyId: string): PilotReport | null {
  if (companyId !== ACME) return null;
  const stages = stagesNow();
  const spendAfter = SPEND_BEFORE - stages.realised.amount;
  const metrics: PilotMetric[] = [
    {
      key: 'yearlySpend',
      label: 'Yearly spend',
      before: SPEND_BEFORE,
      after: spendAfter,
      beforeFormatted: formatINR(SPEND_BEFORE),
      afterFormatted: formatINR(spendAfter),
      changeFormatted: `−${formatINR(SPEND_BEFORE - spendAfter)}`,
      lowerIsBetter: true,
    },
    {
      key: 'seatsInUse',
      label: 'Seats in use',
      before: 71,
      after: 86,
      beforeFormatted: '71%',
      afterFormatted: '86%',
      changeFormatted: '+15 points',
      lowerIsBetter: false,
    },
    {
      key: 'unusedSeats',
      label: 'Unused seats',
      before: 318,
      after: 142,
      beforeFormatted: '318',
      afterFormatted: '142',
      changeFormatted: '−176 seats',
      lowerIsBetter: true,
    },
    {
      key: 'renewalsInTime',
      label: 'Renewals decided in time',
      before: 43,
      after: 100,
      beforeFormatted: '3 of 7',
      afterFormatted: '6 of 6',
      changeFormatted: '43% → 100%',
      lowerIsBetter: false,
    },
    {
      key: 'newSeatsBought',
      label: 'New seats bought',
      before: 64,
      after: 21,
      beforeFormatted: '64',
      afterFormatted: '21',
      changeFormatted: '−43 seats',
      lowerIsBetter: true,
    },
  ];
  const money = (value: number) => ({ value, formatted: formatINR(value) });
  return {
    title: 'Pilot results: Design, Sales and IT',
    teams: ['Design', 'Sales', 'IT'],
    beforeDate: '2026-09-01',
    afterDate: '2026-11-30',
    metrics,
    summary: {
      spend: money(2_84_00_000),
      savingsFound: money(stages.identified.amount),
      applied: money(stages.approved.amount),
      realised: money(stages.realised.amount),
    },
  };
}

// ---- Findings ---------------------------------------------------------------------------------

/** One finding, in the backend's shape (services/reports/anomalies.ts toAnomalyDto). */
function finding(
  f: Pick<Anomaly, 'id' | 'type' | 'noticed' | 'change'> & {
    app: string;
    appId: string | null;
    changePct?: number;
    amount?: number;
    ago: number;
    checkedBy?: { id: string; name: string; ago: number };
  },
): Anomaly {
  return {
    id: f.id,
    type: f.type,
    app: {
      id: f.appId,
      name: f.app,
      kind: f.type === 'SHADOW_SPEND' ? 'APPLICATION' : 'SUBSCRIPTION',
    },
    noticed: f.noticed,
    change: f.change,
    changePct: f.changePct ?? null,
    amount: f.amount === undefined ? null : { value: f.amount, formatted: formatINR(f.amount) },
    details: null,
    status: f.checkedBy ? 'CHECKED' : 'OPEN',
    checkedAt: f.checkedBy ? daysAgo(f.checkedBy.ago) : null,
    checkedBy: f.checkedBy ? { id: f.checkedBy.id, name: f.checkedBy.name } : null,
    detectedAt: daysAgo(f.ago),
  };
}

const KAVYA = { id: 'u_kavya', name: 'Kavya L.' };

const ANOMALIES = (): Anomaly[] => [
  finding({
    id: 'an-1',
    app: 'Salesforce Sales Cloud',
    appId: 'salesforce',
    noticed: 'Price per seat went up 9% at each of the last two renewals.',
    type: 'PRICE_TREND',
    change: '+₹3.8 L a year',
    changePct: 9,
    amount: 3_80_000,
    ago: 1,
  }),
  finding({
    id: 'an-2',
    app: 'AWS Marketplace',
    appId: 'aws',
    noticed: 'November bill was ₹1.9 L. It is usually about ₹1.1 L.',
    type: 'SPEND_ANOMALY',
    change: '+73%',
    changePct: 73,
    amount: 80_000,
    ago: 2,
  }),
  finding({
    id: 'an-3',
    app: 'Adobe Creative Cloud',
    appId: 'adobe',
    noticed: 'Billed for 120 seats. The contract says 110.',
    type: 'CONTRACT_MISMATCH',
    change: '+₹1.1 L a year',
    amount: 1_10_000,
    ago: 3,
  }),
  finding({
    id: 'an-4',
    app: 'Notion',
    appId: null,
    noticed: '4 people pay for Notion on company cards. It is not an approved app.',
    type: 'SHADOW_SPEND',
    change: '+₹48,000 a year',
    amount: 48_000,
    ago: 4,
  }),
  finding({
    id: 'an-5',
    app: 'Zoom Business',
    appId: 'zoom',
    noticed: 'The renewal quote is 12% above this year’s price.',
    type: 'PRICE_TREND',
    change: '+₹77,000 a year',
    changePct: 12,
    amount: 77_000,
    ago: 6,
  }),
  finding({
    id: 'an-6',
    app: 'Datadog',
    appId: 'datadog',
    noticed: 'Usage charges doubled in November.',
    type: 'SPEND_ANOMALY',
    change: '+₹62,000',
    changePct: 100,
    amount: 62_000,
    ago: 8,
  }),
  finding({
    id: 'an-7',
    app: 'Figma',
    appId: 'figma',
    noticed: 'Billed for 45 editors. The contract says 40.',
    type: 'CONTRACT_MISMATCH',
    change: '+₹36,000 a year',
    amount: 36_000,
    ago: 10,
    checkedBy: { ...KAVYA, ago: 7 },
  }),
];

/** Nova Retail: a smaller company with two findings. */
const NOVA_ANOMALIES = (): Anomaly[] => [
  finding({
    id: 'nv-1',
    app: 'Shopify Plus',
    appId: 'shopify-plus',
    noticed: 'Transaction fees were 30% higher than last month.',
    type: 'SPEND_ANOMALY',
    change: '+30%',
    changePct: 30,
    ago: 2,
  }),
  finding({
    id: 'nv-2',
    app: 'Canva Pro',
    appId: null,
    noticed: '2 people pay for Canva Pro on company cards.',
    type: 'SHADOW_SPEND',
    change: '+₹19,000 a year',
    amount: 19_000,
    ago: 5,
  }),
];

// ---- Alerts -----------------------------------------------------------------------------------

/** services/reports/alerts.ts ROLE_LABEL (a company role; anything else is shown as it is) */
const ROLE_LABEL: Partial<Record<Role, string>> = {
  OWNER: 'Owners',
  ADMIN: 'IT admins',
  APP_OWNER: 'App owners',
  FINANCE: 'Finance',
  PROCUREMENT: 'Procurement',
  VIEWER: 'Viewers',
};

/** One rule, in the backend's shape (toRuleDto): `on` and `enabled` agree; recipients are role labels. */
function rule(
  key: string,
  name: string,
  description: string,
  on: boolean,
  roles: Role[],
): AlertRule {
  return {
    key,
    name,
    description,
    on,
    enabled: on,
    recipientsRoles: roles,
    recipients: roles.map((r) => ROLE_LABEL[r] ?? r),
  };
}

const ALERTS = (): AlertRule[] => [
  rule(
    'renewal_notice',
    'Renewal notice date is near',
    '30 days before the last day to cancel or change a contract.',
    true,
    ['APP_OWNER', 'PROCUREMENT'],
  ),
  rule(
    'price_increase',
    'Price goes up at renewal',
    'When a renewal quote or bill is higher than this year’s price.',
    true,
    ['FINANCE', 'PROCUREMENT'],
  ),
  rule(
    'spending_anomaly',
    'Unusual spending',
    'When a bill is 20% or more above the usual amount.',
    true,
    ['FINANCE'],
  ),
  rule(
    'bill_mismatch',
    'Bill does not match contract',
    'When seats or prices on a bill differ from the contract.',
    true,
    ['FINANCE', 'PROCUREMENT'],
  ),
  rule(
    'shadow_it',
    'New app paid on a card',
    'When someone pays for an app that is not approved.',
    true,
    ['ADMIN'],
  ),
  rule(
    'unused_seats',
    'Seats not used for 30 days',
    'A weekly list of seats nobody has used for a month.',
    true,
    ['APP_OWNER'],
  ),
  rule(
    'leaver_seats',
    'Someone left but still has seats',
    'When a person leaves the identity provider but keeps paid seats.',
    true,
    ['ADMIN'],
  ),
  rule(
    'approval_waiting',
    'Approval waiting more than 3 days',
    'A reminder to the next person in the approval chain.',
    false,
    ['OWNER', 'ADMIN'],
  ),
  rule('sync_failed', 'Data sync failed', 'When a connected system stops sending data.', true, [
    'ADMIN',
  ]),
];

// ---- Reports sent automatically ---------------------------------------------------------------

/** services/reports/scheduled.ts WHAT_LABEL */
const WHAT_LABEL: Record<ReportWhat, string> = {
  PILOT: 'Pilot results',
  SPEND_SUMMARY: 'Spend summary',
  RENEWALS: 'Renewals coming up',
  SAVINGS: 'Savings progress',
  ANOMALIES: 'Unusual spending and price changes',
  LICENCES: 'Unused licences',
};
const WHATS = Object.keys(WHAT_LABEL) as ReportWhat[];
const FORMATS: ReportFormat[] = ['PDF', 'EXCEL', 'EMAIL'];
const NEW_REPORT_KEYS = ['name', 'what', 'cron', 'recipients', 'format'];

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ordinal = (n: number) =>
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

interface Cron {
  minute: number;
  hour: number;
  /** null = any */
  day: number | null;
  months: number[] | null;
  weekday: number | null;
}

/**
 * The cron shapes this mock understands: "m h * * w", "m h d * *", "m h d M,M,.. *", "m h * * *".
 * The real server takes any cron; anything else is refused here as if it were invalid.
 */
function parseCron(expr: string): Cron | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const [mi, ho, da, mo, wd] = parts as [string, string, string, string, string];
  const num = (s: string, lo: number, hi: number) =>
    /^\d+$/.test(s) && Number(s) >= lo && Number(s) <= hi ? Number(s) : null;
  const minute = num(mi, 0, 59);
  const hour = num(ho, 0, 23);
  if (minute === null || hour === null) return null;
  const day = da === '*' ? null : num(da, 1, 31);
  const weekday = wd === '*' ? null : num(wd, 0, 7);
  const months = mo === '*' ? null : mo.split(',').map((m) => num(m, 1, 12));
  if ((da !== '*' && day === null) || (wd !== '*' && weekday === null)) return null;
  if (months?.some((m) => m === null)) return null;
  if (day !== null && weekday !== null) return null;
  return {
    minute,
    hour,
    day,
    months: months as number[] | null,
    weekday: weekday === null ? null : weekday % 7,
  };
}

/** The server's own wording (lib/cron.ts describeCron), sent as `schedule`. */
function describeCron(expr: string): string {
  const c = parseCron(expr);
  if (!c) return expr;
  const at = `${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')}`;
  if (c.day === null && c.weekday === null && !c.months) return `Every day, ${at}`;
  if (c.weekday !== null && !c.months) return `Every ${DAY_NAMES[c.weekday]}, ${at}`;
  if (c.day !== null && !c.months) return `${ordinal(c.day)} of every month, ${at}`;
  if (c.day !== null && c.months?.length === 4) return `${ordinal(c.day)} of every quarter, ${at}`;
  return `On schedule "${expr}"`;
}

/** The next time the cron fires after `from` (local time stands in for Asia/Kolkata). */
function nextRun(expr: string, from = new Date()): string | null {
  const c = parseCron(expr);
  if (!c) return null;
  for (let i = 0; i < 400; i++) {
    const t = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, c.hour, c.minute);
    if (t <= from) continue;
    if (c.weekday !== null && t.getDay() !== c.weekday) continue;
    if (c.day !== null && t.getDate() !== c.day) continue;
    if (c.months && !c.months.includes(t.getMonth() + 1)) continue;
    return t.toISOString();
  }
  return null;
}

/** A report as the server sends it (toReportDto), including the fields this screen doesn't read. */
type StoredReport = ScheduledReport & {
  schedule: string;
  lastSentAt: string | null;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
};

function report(
  r: Pick<ScheduledReport, 'id' | 'name' | 'what' | 'cron' | 'recipients' | 'format'> & {
    lastRunAt: string | null;
    createdBy: { id: string; name: string } | null;
  },
): StoredReport {
  return {
    id: r.id,
    name: r.name,
    what: r.what,
    whatLabel: WHAT_LABEL[r.what],
    cron: r.cron,
    schedule: describeCron(r.cron),
    recipients: r.recipients,
    format: r.format,
    lastRunAt: r.lastRunAt,
    lastSentAt: r.lastRunAt,
    nextRunAt: nextRun(r.cron),
    createdBy: r.createdBy,
    createdAt: daysAgo(90),
  };
}

const SCHEDULED = (): StoredReport[] => [
  report({
    id: 'rp-1',
    name: 'Monthly spend summary',
    what: 'SPEND_SUMMARY',
    cron: '0 9 1 * *',
    recipients: ['kavya@acme.example', 'cfo@acme.example'],
    format: 'PDF',
    lastRunAt: daysAgo(4),
    createdBy: KAVYA,
  }),
  report({
    id: 'rp-2',
    name: 'Weekly renewals coming up',
    what: 'RENEWALS',
    cron: '0 9 * * 1',
    recipients: ['priya@acme.example', 'meera@acme.example', 'arun@acme.example'],
    format: 'EXCEL',
    lastRunAt: daysAgo(4),
    createdBy: KAVYA,
  }),
  report({
    id: 'rp-3',
    name: 'Quarterly savings progress',
    what: 'SAVINGS',
    cron: '0 9 1 1,4,7,10 *',
    recipients: [
      'cfo@acme.example',
      'ceo@acme.example',
      'kavya@acme.example',
      'priya@acme.example',
    ],
    format: 'PDF',
    lastRunAt: daysAgo(65),
    createdBy: KAVYA,
  }),
  report({
    id: 'rp-4',
    name: 'Monthly unused licences',
    what: 'LICENCES',
    cron: '0 9 1 * *',
    recipients: ['it@acme.example'],
    format: 'EMAIL',
    lastRunAt: daysAgo(4),
    createdBy: null,
  }),
];

/**
 * Reports only go to people of the company (the server checks members and employees).
 * Here: a mock account that belongs to the company, or an address on the company's own domain.
 */
function inCompany(companyId: string, email: string): boolean {
  const domain = `${companyId.replace(/^c_/, '').replace(/_/g, '-')}.example`;
  if (email.endsWith(`@${domain}`)) return true;
  return mockAccounts[email]?.memberships.some((m) => m.companyId === companyId) ?? false;
}

// ---- State per company ------------------------------------------------------------------------

interface CompanyState {
  anomalies: Anomaly[];
  alerts: AlertRule[];
  scheduled: StoredReport[];
  nextId: number;
}

const states = new Map<string, CompanyState>();

function stateFor(companyId: string): CompanyState {
  let s = states.get(companyId);
  if (!s) {
    const acme = companyId === ACME;
    s = {
      anomalies: acme ? ANOMALIES() : NOVA_ANOMALIES(),
      alerts: ALERTS(),
      scheduled: acme ? SCHEDULED() : [],
      nextId: 100,
    };
    states.set(companyId, s);
  }
  return s;
}

export function resetReportsMock() {
  states.clear();
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** validators/reports.ts newReportBody (a strict object), field by field, in the server's words. */
function checkNewReport(body: Record<string, unknown>): Record<string, string> | null {
  const fields: Record<string, string> = {};
  for (const key of Object.keys(body)) {
    if (!NEW_REPORT_KEYS.includes(key)) fields[key] = `Unrecognized key: "${key}"`;
  }
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) fields.name = 'Give the report a name';
  else if (name.length > 120) fields.name = 'At most 120 characters';
  if (typeof body.what !== 'string' || !WHATS.includes(body.what as ReportWhat)) {
    fields.what = 'Choose what the report shows';
  }
  if (typeof body.cron !== 'string' || !body.cron.trim()) fields.cron = 'Choose when it is sent';
  else if (!parseCron(body.cron)) fields.cron = 'That schedule is not a valid cron';
  const list = body.recipients;
  if (!Array.isArray(list) || !list.every((e): e is string => typeof e === 'string')) {
    fields.recipients = 'Send a list of email addresses';
  } else if (list.length === 0) fields.recipients = 'Add at least one person';
  else if (list.length > 20) fields.recipients = 'At most 20 people';
  else if (!list.every((e) => EMAIL.test(e) && e.length <= 254)) {
    fields.recipients = 'Check the email addresses';
  }
  if (typeof body.format !== 'string' || !FORMATS.includes(body.format as ReportFormat)) {
    fields.format = 'Choose PDF, EXCEL or EMAIL';
  }
  return Object.keys(fields).length > 0 ? fields : null;
}

export const reportsHandlers = [
  http.get('/api/reports/pilot', async ({ request }) => {
    const who = accessOf(request);
    if (who instanceof Response) return who;
    await lag();
    const pilot = pilotFor(who.companyId);
    return pilot
      ? HttpResponse.json(pilot)
      : apiError(404, 'NOT_FOUND', 'This company has not run a pilot yet');
  }),

  http.get('/api/reports/pilot.pdf', async ({ request }) => {
    const who = accessOf(request);
    if (who instanceof Response) return who;
    await lag(600);
    const pilot = pilotFor(who.companyId);
    if (!pilot) return apiError(404, 'NOT_FOUND', 'This company has not run a pilot yet');
    return new HttpResponse(mockPdf(pilot.title), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="spendwise-pilot-results.pdf"',
      },
    });
  }),

  http.get('/api/reports/anomalies', async ({ request }) => {
    const who = accessOf(request);
    if (who instanceof Response) return who;
    await lag();
    const items = [...stateFor(who.companyId).anomalies].sort((a, b) =>
      b.detectedAt.localeCompare(a.detectedAt),
    );
    const checked = items.filter((a) => a.status === 'CHECKED').length;
    return HttpResponse.json({
      items,
      nextCursor: null,
      counts: { open: items.length - checked, checked },
    } satisfies AnomalyList);
  }),

  http.patch('/api/reports/anomalies/:id', async ({ request, params }) => {
    const who = accessOf(request);
    if (who instanceof Response) return who;
    if (!may(who.role, CHECKERS)) {
      return apiError(403, 'FORBIDDEN', 'Only owners, admins, finance and procurement can do this');
    }
    // { checked: boolean } or the web app's { status: 'CHECKED' | 'OPEN' }, and nothing else
    const body: unknown = await request.json().catch(() => null);
    let checked: boolean | null = null;
    if (isRecord(body) && Object.keys(body).length === 1) {
      if (typeof body.checked === 'boolean') checked = body.checked;
      else if (body.status === 'CHECKED' || body.status === 'OPEN') {
        checked = body.status === 'CHECKED';
      }
    }
    if (checked === null) {
      return apiError(400, 'VALIDATION_ERROR', 'Send { "checked": true } or { "checked": false }');
    }
    const found = stateFor(who.companyId).anomalies.find((a) => a.id === params.id);
    if (!found) return apiError(404, 'NOT_FOUND', 'Finding not found');
    await lag(250);
    const to: AnomalyStatus = checked ? 'CHECKED' : 'OPEN';
    if (found.status !== to) {
      found.status = to;
      found.checkedAt = checked ? new Date().toISOString() : null;
      found.checkedBy = checked ? { id: who.userId, name: who.name } : null;
    }
    return HttpResponse.json(found);
  }),

  http.get('/api/alerts', async ({ request }) => {
    const who = accessOf(request);
    if (who instanceof Response) return who;
    await lag();
    return HttpResponse.json({
      items: stateFor(who.companyId).alerts,
      preference: { delivery: 'INSTANT', source: 'COMPANY' },
    });
  }),

  http.patch('/api/alerts', async ({ request }) => {
    const who = accessOf(request);
    if (who instanceof Response) return who;
    if (!may(who.role, ALERT_ADMINS)) {
      return apiError(403, 'FORBIDDEN', 'Only an owner or admin can change alerts');
    }
    const body: unknown = await request.json().catch(() => null);
    if (!isRecord(body)) {
      return apiError(400, 'VALIDATION_ERROR', 'Send "on" or "recipientsRoles"');
    }
    const on = typeof body.on === 'boolean' ? body.on : body.enabled;
    const roles = body.recipientsRoles;
    if (typeof on !== 'boolean' && !Array.isArray(roles)) {
      return apiError(400, 'VALIDATION_ERROR', 'Send "on" or "recipientsRoles"');
    }
    const alert = stateFor(who.companyId).alerts.find((a) => a.key === body.key);
    if (!alert) {
      return apiError(400, 'VALIDATION_ERROR', 'Validation failed', { key: 'Unknown alert' });
    }
    await lag(200);
    if (typeof on === 'boolean') {
      alert.on = on;
      alert.enabled = on;
    }
    if (Array.isArray(roles)) {
      alert.recipientsRoles = [...new Set(roles as Role[])];
      alert.recipients = alert.recipientsRoles.map((r) => ROLE_LABEL[r] ?? r);
    }
    return HttpResponse.json(alert);
  }),

  http.get('/api/reports/scheduled', async ({ request }) => {
    const who = accessOf(request);
    if (who instanceof Response) return who;
    await lag();
    return HttpResponse.json({
      items: stateFor(who.companyId).scheduled,
      nextCursor: null,
    } satisfies ScheduledReportList);
  }),

  http.post('/api/reports/scheduled', async ({ request }) => {
    const who = accessOf(request);
    if (who instanceof Response) return who;
    if (!may(who.role, REPORT_MAKERS)) {
      return apiError(403, 'FORBIDDEN', 'Only owners, admins and finance can create reports');
    }
    const body: unknown = await request.json().catch(() => null);
    if (!isRecord(body)) return apiError(400, 'VALIDATION_ERROR', 'Send the report as JSON');
    const fields = checkNewReport(body);
    if (fields) return apiError(400, 'VALIDATION_ERROR', 'Validation failed', fields);

    const name = String(body.name).trim();
    const recipients = [
      ...new Set((body.recipients as string[]).map((e) => e.trim().toLowerCase())),
    ];
    const outside = recipients.filter((e) => !inCompany(who.companyId, e));
    if (outside.length > 0) {
      const more = outside.length > 3 ? ` and ${outside.length - 3} more` : '';
      return apiError(
        422,
        'RECIPIENT_OUTSIDE_COMPANY',
        `Reports can only go to people in this company. Not found: ${outside.slice(0, 3).join(', ')}${more}`,
      );
    }
    const s = stateFor(who.companyId);
    const taken = s.scheduled.find((r) => r.name.toLowerCase() === name.toLowerCase());
    if (taken) {
      return apiError(409, 'CONFLICT', `There is already a report called "${taken.name}"`);
    }
    await lag(400);
    const created = report({
      id: `rp-${s.nextId++}`,
      name,
      what: body.what as ReportWhat,
      cron: String(body.cron).trim().replace(/\s+/g, ' '),
      recipients,
      format: body.format as ReportFormat,
      lastRunAt: null,
      createdBy: { id: who.userId, name: who.name },
    });
    s.scheduled.push(created);
    return HttpResponse.json(created, { status: 201 });
  }),

  http.post('/api/reports/:id/run', async ({ request, params }) => {
    const who = accessOf(request);
    if (who instanceof Response) return who;
    if (!may(who.role, REPORT_MAKERS)) {
      return apiError(403, 'FORBIDDEN', 'Only owners, admins and finance can send reports');
    }
    const found = stateFor(who.companyId).scheduled.find((r) => r.id === params.id);
    if (!found) return apiError(404, 'NOT_FOUND', 'Report not found');
    await lag(700);
    const sentAt = new Date().toISOString();
    found.lastRunAt = sentAt;
    found.lastSentAt = sentAt;
    const n = found.recipients.length;
    return HttpResponse.json({
      report: found,
      message: `${found.name} is on its way to ${n} ${n === 1 ? 'person' : 'people'}`,
      sentAt,
    } satisfies ReportRun);
  }),
];
