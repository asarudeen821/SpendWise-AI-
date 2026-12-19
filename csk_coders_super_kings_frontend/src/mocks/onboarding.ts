import { delay, http, HttpResponse } from 'msw';
import type { DashboardSummary, WasteKey } from '@/api/dashboard';
import type { ImportPreview, ImportRow } from '@/api/imports';
import type { Invite } from '@/api/invites';
import type { CompanySettings } from '@/api/merchant';
import type { OnboardingProgress, OnboardingResults } from '@/api/onboarding';
import { env } from '@/lib/env';
import { isOnboardingStep, type OnboardingStep } from '@/lib/onboardingOptions';
import { summaryFor as dashboardSummaryFor } from './dashboardData';
import { hasConnectedSystem } from './integrationsData';
import { mockAccounts, mockCompanyStats } from './data';

/*
 * Mock onboarding APIs: /api/onboarding, /api/merchant, /api/imports, /api/seed/sample,
 * /api/invites, and the step-4 numbers (onboardingSummaryFor). State is kept per company (X-Merchant-Id).
 * Companies that already have data (Acme, Nova…) count as set up; new ones start at step 1.
 */

/** What the server stores; the rest of OnboardingProgress is worked out on each read. */
type StoredProgress = Pick<OnboardingProgress, 'currentStep' | 'completed' | 'finishedAt'>;

interface CompanyState {
  progress: StoredProgress;
  /** Invites sent from step 3 (companies with data already count as having invited people). */
  invitesSent: number;
  settings: CompanySettings;
  /** Subscriptions added from a file or the sample. */
  added: number;
  sample: boolean;
}

const states = new Map<string, CompanyState>();
const previews = new Map<string, ImportPreview>();
let importSeq = 0;
/** Company names before a rename, put back by the reset. */
const originalNames = new Map<string, string>();

export function resetOnboardingMock() {
  for (const account of Object.values(mockAccounts)) {
    for (const m of account.memberships) {
      const name = originalNames.get(m.companyId);
      if (name) m.name = name;
    }
  }
  originalNames.clear();
  states.clear();
  previews.clear();
  importSeq = 0;
}

const errorJson = (status: number, code: string, message: string) =>
  HttpResponse.json({ code, message }, { status });

const wait = (ms: number) => delay(env.isTest ? 0 : ms);

function companyName(companyId: string): string {
  for (const account of Object.values(mockAccounts)) {
    const found = account.memberships.find((m) => m.companyId === companyId);
    if (found) return found.name;
  }
  return 'Your company';
}

function stateFor(companyId: string): CompanyState {
  let state = states.get(companyId);
  if (!state) {
    const setUp = Boolean(mockCompanyStats[companyId]);
    state = {
      progress: setUp
        ? { currentStep: 4, completed: [1, 2, 3, 4], finishedAt: '2026-10-01T10:00:00Z' }
        : { currentStep: 1, completed: [], finishedAt: null },
      settings: {
        name: companyName(companyId),
        logoUrl: null,
        brandColour: '#4338CA',
        currency: 'INR',
        timeZone: 'Asia/Kolkata',
        fyStartMonth: 4,
      },
      added: setUp ? (mockCompanyStats[companyId]?.appCount ?? 0) : 0,
      invitesSent: setUp ? 4 : 0,
      sample: false,
    };
    states.set(companyId, state);
  }
  return state;
}

/** The company the request is for, or a 4xx response. */
function companyOf(request: Request): string | Response {
  // Any signed-in token, a staff read-only one included (the server lets every role read setup progress)
  if (!/^Bearer \S+/.test(request.headers.get('Authorization') ?? '')) {
    return errorJson(401, 'UNAUTHORIZED', 'Not signed in');
  }
  const companyId = request.headers.get('X-Merchant-Id');
  if (!companyId) return errorJson(400, 'NO_COMPANY', 'Pick a company first');
  return companyId;
}

// ---- CSV ------------------------------------------------------------------

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Reads YYYY-MM-DD or DD/MM/YYYY. Returns an ISO date, or the reason it isn't one. */
export function readDate(text: string): { iso: string } | { problem: string } {
  const value = text.trim();
  if (!value) return { problem: 'Renewal date is missing.' };
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)))
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else return { problem: `"${value}" isn't a date we can read. Use YYYY-MM-DD.` };

  if (m < 1 || m > 12) return { problem: `"${value}" isn't a date we can read. Use YYYY-MM-DD.` };
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d < 1 || d > daysInMonth) {
    return { problem: `${d} ${MONTH_NAMES[m - 1]} isn't a real date.` };
  }
  return { iso: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` };
}

const REQUIRED_COLUMNS = ['app', 'seats', 'renewal_date'];

/** Very small CSV reader: commas, optional double quotes, no embedded newlines. */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      cells.push(cell);
      cell = '';
    } else cell += ch;
  }
  cells.push(cell);
  return cells.map((c) => c.trim());
}

export function parseSubscriptionsCsv(text: string): ImportRow[] | { missing: string[] } {
  const lines = text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '');
  const header = splitCsvLine(lines[0] ?? '').map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const missing = REQUIRED_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) return { missing };

  const at = (cells: string[], name: string) => cells[header.indexOf(name)] ?? '';
  return lines.slice(1).map((line, index) => {
    const cells = splitCsvLine(line);
    const app = at(cells, 'app');
    const seatsText = at(cells, 'seats');
    const renewsText = at(cells, 'renewal_date');
    const seats = /^\d+$/.test(seatsText) ? Number(seatsText) : null;
    const date = readDate(renewsText);
    let problem: string | null = null;
    if (!app) problem = 'App name is missing.';
    else if (seats === null) problem = `"${seatsText}" isn't a number of seats.`;
    else if ('problem' in date) problem = date.problem;
    return {
      row: index + 1,
      app,
      seats,
      renewsOn: 'iso' in date ? date.iso : null,
      renewsText,
      problem,
    };
  });
}

const DEMO_APPS = [
  'Salesforce Sales Cloud',
  'Adobe Creative Cloud',
  'Slack Business+',
  'Zoom Business',
  'Atlassian Jira',
  'Notion Plus',
  'Miro Business',
  'Figma Organization',
  'HubSpot Marketing',
  'Microsoft 365 E3',
  'Google Workspace',
  'Asana Business',
  'DocuSign Business',
  'Dropbox Business',
  'Zendesk Suite',
];

/** The 86-row demo file used in the browser and tests. Row 7 has a date that doesn't exist. */
export function buildDemoSubscriptionsCsv(): string {
  const rows = ['app,seats,price_inr,renewal_date'];
  rows.push('Salesforce Sales Cloud,200,1450000,2027-01-14');
  rows.push('Adobe Creative Cloud,120,640000,2026-12-14');
  for (let n = 3; n <= 86; n += 1) {
    if (n === 7) {
      rows.push('Miro Business,120,210000,31/02/2027');
      continue;
    }
    const app = `${DEMO_APPS[n % DEMO_APPS.length]} ${Math.ceil(n / DEMO_APPS.length)}`;
    const month = String((n % 12) + 1).padStart(2, '0');
    rows.push(`${app},${10 + ((n * 7) % 90)},${50000 + n * 1000},2027-${month}-10`);
  }
  return `${rows.join('\n')}\n`;
}

const TEMPLATE_HEADERS: Record<string, string> = {
  subscriptions: 'app,seats,price_inr,renewal_date',
  procurement: 'po_number,app,seats_requested,contract_end,amount_inr',
  employees: 'email,name,team,status,left_on',
  usage: 'email,app,last_used_on',
  invoices: 'invoice_number,app,paid_on,amount_inr',
};

/**
 * /api/dashboard/summary for a company that brought data in during onboarding: the board's
 * numbers (Acme's), with the app count from the sample or the file. null when nothing was
 * brought in here, so the dashboard mock answers instead (see handlers.ts).
 */
export function onboardingSummaryFor(companyId: string | null): DashboardSummary | null {
  const state = companyId ? states.get(companyId) : undefined;
  if (!state || state.added === 0) return null;
  const board = dashboardSummaryFor('c_acme');
  const apps = state.sample ? board.five.apps : state.added;
  return {
    ...board,
    company: { name: state.settings.name },
    isSample: state.sample,
    five: { ...board.five, apps },
    kpis: { ...board.kpis, apps },
  };
}

/** Step 4's numbers, read off the same board the dashboard mock uses. */
function toOnboardingResults(s: DashboardSummary): OnboardingResults {
  const row = (key: WasteKey) => {
    const w = s.waste.find((r) => r.key === key);
    return { count: w?.count ?? 0, savingsInr: w?.amount ?? 0 };
  };
  return {
    appsChecked: s.five.apps,
    seatsChecked: s.five.seatsTotal,
    yearlySavingsInr: s.five.savingsPerYear,
    yearlySpendInr: s.five.yearlySpend,
    changeCount: s.savingsStages.identified.ideas,
    unusedSeats: row('unused'),
    overlaps: row('duplicate-tools'),
    leavers: row('leavers'),
  };
}

async function toDataUrl(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${file.type || 'application/octet-stream'};base64,${btoa(binary)}`;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The server's checklist, labels and pages exactly as GET /api/onboarding returns them. */
const CHECKLIST = [
  { key: 'company', label: 'Add your company details', href: 'settings' },
  { key: 'data', label: 'Bring in your software data', href: 'integrations' },
  { key: 'team', label: 'Invite your team', href: 'people' },
  { key: 'approvers', label: 'Set who approves changes', href: 'settings?tab=approvals' },
  { key: 'first-idea', label: 'Send your first savings idea', href: 'savings-ideas' },
] as const;

/** GET /api/onboarding's full answer: stored progress plus what setup has achieved. */
function progressOf(companyId: string): OnboardingProgress {
  const state = stateFor(companyId);
  const setUp = Boolean(mockCompanyStats[companyId]);
  const dataSource: OnboardingProgress['dataSource'] = hasConnectedSystem(companyId)
    ? 'INTEGRATION'
    : state.sample
      ? 'SAMPLE'
      : state.added > 0
        ? 'IMPORT'
        : null;
  const done: Record<(typeof CHECKLIST)[number]['key'], boolean> = {
    company: Boolean(state.settings.name.trim()) && Boolean(state.settings.logoUrl),
    data: dataSource !== null,
    team: state.invitesSent > 0,
    approvers: setUp,
    'first-idea': setUp,
  };
  return {
    ...state.progress,
    dataSource,
    invitesSent: state.invitesSent,
    checklist: CHECKLIST.map((c) => ({ ...c, done: done[c.key] })),
  };
}

export const onboardingHandlers = [
  http.get('/api/onboarding', async ({ request }) => {
    await wait(400);
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    return HttpResponse.json(progressOf(companyId));
  }),

  http.patch('/api/onboarding', async ({ request }) => {
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    const body = (await request.json()) as Partial<OnboardingProgress>;
    const state = stateFor(companyId);
    const completed = (body.completed ?? []).filter(isOnboardingStep);
    const step = Number(body.currentStep);
    state.progress = {
      ...state.progress,
      currentStep: isOnboardingStep(step) ? step : state.progress.currentStep,
      completed: [...new Set(completed)].sort() as OnboardingStep[],
    };
    return HttpResponse.json(progressOf(companyId));
  }),

  http.post('/api/onboarding/complete', async ({ request }) => {
    await wait(300);
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    const state = stateFor(companyId);
    state.progress = {
      currentStep: 4,
      completed: [1, 2, 3, 4],
      finishedAt: new Date().toISOString(),
    };
    return HttpResponse.json(progressOf(companyId));
  }),

  // "Skip for now": ends setup where it is (owners and admins, empty strict body). A second call keeps the first time.
  http.post('/api/onboarding/skip', async ({ request }) => {
    await wait(300);
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || Object.keys(body).length > 0) {
      return errorJson(400, 'VALIDATION_ERROR', 'Check the highlighted fields');
    }
    const state = stateFor(companyId);
    state.progress = {
      ...state.progress,
      finishedAt: state.progress.finishedAt ?? new Date().toISOString(),
    };
    return HttpResponse.json(progressOf(companyId));
  }),

  http.get('/api/onboarding/results', async ({ request }) => {
    await wait(400);
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    return HttpResponse.json(
      toOnboardingResults(onboardingSummaryFor(companyId) ?? dashboardSummaryFor(companyId)),
    );
  }),

  http.get('/api/merchant', async ({ request }) => {
    await wait(300);
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    return HttpResponse.json(stateFor(companyId).settings);
  }),

  http.patch('/api/merchant', async ({ request }) => {
    await wait(500);
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    const body = (await request.json()) as Partial<CompanySettings>;
    const name = body.name?.trim() ?? '';
    if (name.length < 2) return errorJson(422, 'VALIDATION', 'Enter your company name');
    const state = stateFor(companyId);
    state.settings = { ...state.settings, ...body, name, logoUrl: state.settings.logoUrl };
    // Keep the name in sign-in data in step with the settings
    for (const account of Object.values(mockAccounts)) {
      for (const m of account.memberships) {
        if (m.companyId !== companyId) continue;
        if (!originalNames.has(companyId)) originalNames.set(companyId, m.name);
        m.name = name;
      }
    }
    return HttpResponse.json(state.settings);
  }),

  http.post('/api/merchant/logo', async ({ request }) => {
    await wait(600);
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    const file = (await request.formData()).get('file');
    if (!(file instanceof File)) return errorJson(400, 'NO_FILE', 'Choose a file');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 1024 * 1024) {
      return errorJson(422, 'BAD_LOGO', 'Use a PNG, JPG or WebP file up to 1 MB');
    }
    const logoUrl = await toDataUrl(file);
    stateFor(companyId).settings.logoUrl = logoUrl;
    return HttpResponse.json({ logoUrl });
  }),

  http.delete('/api/merchant/logo', async ({ request }) => {
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    stateFor(companyId).settings.logoUrl = null;
    return new HttpResponse(null, { status: 204 });
  }),

  http.get('/api/imports/templates/:kind', ({ params }) => {
    const header = TEMPLATE_HEADERS[String(params.kind)];
    if (!header) return errorJson(404, 'NOT_FOUND', 'No such template');
    const example =
      params.kind === 'subscriptions' ? 'Salesforce Sales Cloud,200,1450000,2027-01-14\n' : '';
    return new HttpResponse(`${header}\n${example}`, { headers: { 'Content-Type': 'text/csv' } });
  }),

  http.post('/api/imports/subscriptions', async ({ request }) => {
    await wait(900);
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    const file = (await request.formData()).get('file');
    if (!(file instanceof File)) return errorJson(400, 'NO_FILE', 'Choose a file');
    if (/\.xlsx$/i.test(file.name)) {
      return errorJson(
        422,
        'UNSUPPORTED_FILE',
        "We can't read Excel files yet. Save it as CSV and upload that.",
      );
    }
    const parsed = parseSubscriptionsCsv(await file.text());
    if (!Array.isArray(parsed)) {
      return errorJson(
        422,
        'MISSING_COLUMNS',
        `This file is missing ${parsed.missing.join(', ')}. Start from the Subscriptions template.`,
      );
    }
    if (parsed.length === 0) return errorJson(422, 'EMPTY_FILE', 'This file has no rows.');
    importSeq += 1;
    const preview: ImportPreview = {
      importId: `imp_${importSeq}`,
      fileName: file.name,
      rowCount: parsed.length,
      readyCount: parsed.filter((r) => !r.problem).length,
      rows: parsed,
    };
    previews.set(preview.importId, preview);
    return HttpResponse.json(preview);
  }),

  http.post('/api/imports/:id/commit', async ({ request, params }) => {
    await wait(700);
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    const preview = previews.get(String(params.id));
    if (!preview) return errorJson(404, 'IMPORT_EXPIRED', 'Upload the file again.');
    const { skipRows = [] } = (await request.json()) as { skipRows?: number[] };
    const added = preview.rows.filter((r) => !r.problem && !skipRows.includes(r.row)).length;
    const state = stateFor(companyId);
    state.added += added;
    state.sample = false;
    previews.delete(preview.importId);
    return HttpResponse.json({ added });
  }),

  http.post('/api/seed/sample', async ({ request }) => {
    await wait(1500);
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    const state = stateFor(companyId);
    state.added = 86;
    state.sample = true;
    return HttpResponse.json({ added: 86 });
  }),

  http.post('/api/invites', async ({ request }) => {
    await wait(700);
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    const { invites = [] } = (await request.json()) as { invites?: Invite[] };
    const sent = invites.filter((i) => EMAIL.test(i.email));
    const rejected = invites
      .filter((i) => !EMAIL.test(i.email))
      .map((i) => ({ email: i.email, reason: 'Not a valid email' }));
    stateFor(companyId).invitesSent += sent.length;
    return HttpResponse.json({ sent, rejected });
  }),
];
