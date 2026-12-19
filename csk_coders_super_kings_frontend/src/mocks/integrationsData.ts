import { delay, http, HttpResponse } from 'msw';
import type {
  DataCheck,
  DataChecksResponse,
  ImportSummary,
  Integration,
  IntegrationsResponse,
} from '@/api/integrations';
import { env } from '@/lib/env';
import { mockCompanyStats } from './data';
import { MOCK_TODAY } from './subscriptionsData';

/*
 * Mock Integrations: GET /api/integrations, POST /api/integrations/:key/connect | sync | disconnect,
 * GET /api/data-checks, POST /api/imports/:kind, POST /api/imports/:id/commit. State is kept per company.
 * Setup-wizard imports (kind "subscriptions", ids it made) fall through to the onboarding mock.
 */

const errorJson = (status: number, code: string, message: string) =>
  HttpResponse.json({ code, message }, { status });
const wait = (ms: number) => delay(env.isTest ? 0 : ms);

const NOW = Date.parse(MOCK_TODAY) + 9 * 3_600_000;
const nowIso = () => new Date(NOW).toISOString();
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();

type Seed = Omit<
  Integration,
  'lastFileAt' | 'issue' | 'autoEveryHours' | 'canUploadInstead' | 'uploadKind' | 'lastSyncAt'
> &
  Partial<Integration>;

const seed = (): Integration[] =>
  (
    [
      {
        key: 'tally',
        name: 'Tally Prime',
        group: 'finance',
        status: 'connected',
        description: 'Payments and invoices by vendor',
        lastSyncAt: ago(2),
        autoEveryHours: 6,
        canUploadInstead: true,
        uploadKind: 'invoices',
      },
      {
        key: 'zoho_books',
        name: 'Zoho Books',
        group: 'finance',
        status: 'spreadsheet',
        description: 'Bills paid, from the monthly export',
        lastFileAt: ago(24 * 6),
        uploadKind: 'invoices',
      },
      {
        key: 'sap',
        name: 'SAP S/4HANA',
        group: 'finance',
        status: 'attention',
        description: 'Purchase orders and payments',
        lastSyncAt: ago(24 * 9),
        autoEveryHours: 6,
        issue: 'The sign-in expired. Reconnect to keep payments up to date.',
        canUploadInstead: true,
        uploadKind: 'invoices',
      },
      {
        key: 'netsuite',
        name: 'Oracle NetSuite',
        group: 'finance',
        status: 'not-connected',
        description: 'Payments and invoices by vendor',
        canUploadInstead: true,
        uploadKind: 'invoices',
      },
      {
        key: 'coupa',
        name: 'Coupa',
        group: 'procurement',
        status: 'connected',
        description: 'Purchase orders and contracts',
        lastSyncAt: ago(3),
        autoEveryHours: 6,
        canUploadInstead: true,
        uploadKind: 'procurement',
      },
      {
        key: 'ariba',
        name: 'SAP Ariba',
        group: 'procurement',
        status: 'spreadsheet',
        description: 'Contract end dates and seat requests',
        lastFileAt: ago(24 * 12),
        uploadKind: 'procurement',
      },
      {
        key: 'procurement',
        name: 'Procurement tracker',
        group: 'procurement',
        status: 'spreadsheet',
        description: 'Purchase orders kept in a sheet',
        lastFileAt: ago(24 * 3),
        uploadKind: 'procurement',
      },
      {
        key: 'keka',
        name: 'Keka HR',
        group: 'employees',
        status: 'connected',
        description: 'Who works here, who left or moved team',
        lastSyncAt: ago(1),
        autoEveryHours: 6,
        canUploadInstead: true,
        uploadKind: 'employees',
      },
      {
        key: 'darwinbox',
        name: 'Darwinbox',
        group: 'employees',
        status: 'connected',
        description: 'Joiners, leavers and team changes',
        lastSyncAt: ago(5),
        autoEveryHours: 6,
        canUploadInstead: true,
        uploadKind: 'employees',
      },
      {
        key: 'okta',
        name: 'Okta',
        group: 'employees',
        status: 'connected',
        description: 'Who signs in to which app',
        lastSyncAt: ago(1),
        autoEveryHours: 6,
        canUploadInstead: true,
        uploadKind: 'usage',
      },
      {
        key: 'google_workspace',
        name: 'Google Workspace',
        group: 'vendor-apis',
        status: 'connected',
        description: 'Seats and last sign-in',
        lastSyncAt: ago(1),
        autoEveryHours: 6,
        canUploadInstead: true,
        uploadKind: 'usage',
      },
      {
        key: 'microsoft365',
        name: 'Microsoft 365',
        group: 'vendor-apis',
        status: 'connected',
        description: 'Licences and last activity',
        lastSyncAt: ago(2),
        autoEveryHours: 6,
        canUploadInstead: true,
        uploadKind: 'usage',
      },
      {
        key: 'slack',
        name: 'Slack',
        group: 'vendor-apis',
        status: 'connected',
        description: 'Seats and last active day',
        lastSyncAt: ago(4),
        autoEveryHours: 6,
        canUploadInstead: true,
        uploadKind: 'usage',
      },
      {
        key: 'zoom',
        name: 'Zoom',
        group: 'vendor-apis',
        status: 'attention',
        description: 'Licences and meetings hosted',
        lastSyncAt: ago(24 * 4),
        autoEveryHours: 6,
        issue: 'Zoom says we no longer have permission to read licences.',
        canUploadInstead: true,
        uploadKind: 'usage',
      },
      {
        key: 'salesforce',
        name: 'Salesforce',
        group: 'vendor-apis',
        status: 'not-connected',
        description: 'Licences and last login',
        canUploadInstead: true,
        uploadKind: 'usage',
      },
      {
        key: 'atlassian',
        name: 'Atlassian',
        group: 'vendor-apis',
        status: 'not-connected',
        description: 'Seats for Jira and Confluence',
        canUploadInstead: true,
        uploadKind: 'usage',
      },
    ] satisfies Seed[]
  ).map((s) => ({
    lastSyncAt: null,
    lastFileAt: null,
    autoEveryHours: null,
    issue: null,
    canUploadInstead: false,
    ...s,
  }));

interface CompanyState {
  items: Integration[];
  checks: DataCheck[];
  lastImport: DataChecksResponse['lastImport'];
  lastFullSyncAt: string;
}

const states = new Map<string, CompanyState>();
const previews = new Map<string, ImportSummary & { source: string | null; kind: string }>();
let seq = 0;

export function resetIntegrationsMock() {
  states.clear();
  previews.clear();
  seq = 0;
}

const seedChecks = (): DataCheck[] => [
  {
    key: 'company',
    title: 'Right company',
    detail: 'Every row matches Acme Industries.',
    state: 'passed',
    action: null,
  },
  {
    key: 'people',
    title: 'People matched',
    detail: '7 emails in the last file match nobody yet.',
    state: 'attention',
    action: null,
  },
  {
    key: 'duplicates',
    title: 'Duplicates',
    detail: 'No app appears twice.',
    state: 'passed',
    action: null,
  },
  {
    key: 'prices',
    title: 'Missing prices',
    detail: '3 apps have no price.',
    state: 'attention',
    action: { label: 'Add prices', to: 'subscriptions' },
  },
];

function stateFor(companyId: string): CompanyState {
  let s = states.get(companyId);
  if (!s) {
    // A new company (one with no data yet) has connected nothing, like the server's empty list
    const items = mockCompanyStats[companyId]
      ? seed()
      : seed().map((i) => ({
          ...i,
          status: 'not-connected' as const,
          lastSyncAt: null,
          lastFileAt: null,
          autoEveryHours: null,
          issue: null,
        }));
    s = { items, checks: seedChecks(), lastImport: null, lastFullSyncAt: ago(2) };
    states.set(companyId, s);
  }
  return s;
}

/** Whether any system is connected (the onboarding checklist counts it as the company's data). */
export const hasConnectedSystem = (companyId: string) =>
  stateFor(companyId).items.some((i) => i.status === 'connected');

export function integrationsFor(companyId: string): IntegrationsResponse {
  const s = stateFor(companyId);
  const live = s.items.filter((i) => i.status === 'connected' || i.status === 'spreadsheet');
  const vendorLive = s.items.filter(
    (i) => i.group === 'vendor-apis' && i.status === 'connected',
  ).length;
  return {
    items: s.items,
    summary: {
      connected: live.length,
      vendorApps: { withUsage: 12 + vendorLive * 2, total: 22 },
      needsAttention: s.items.filter((i) => i.status === 'attention').length,
      lastFullSyncAt: s.lastFullSyncAt,
      nextSyncInHours: 4,
    },
  };
}

function companyOf(request: Request): string | Response {
  if (!request.headers.get('Authorization')?.startsWith('Bearer mock-access.')) {
    return errorJson(401, 'UNAUTHORIZED', 'Not signed in');
  }
  const companyId = request.headers.get('X-Merchant-Id');
  if (!companyId) return errorJson(400, 'NO_COMPANY', 'Pick a company first');
  return companyId;
}

/** Roles live in the mock token's account; a viewer may look but not change anything. */
function canChange(request: Request): boolean {
  const email = (() => {
    try {
      return atob(request.headers.get('Authorization')?.split('.')[1] ?? '');
    } catch {
      return '';
    }
  })();
  return !/^(finance|viewer)@/.test(email);
}

const find = (s: CompanyState, key: string) => s.items.find((i) => i.key === key);

export const integrationsHandlers = [
  http.get('/api/integrations', async ({ request }) => {
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    await wait(250);
    return HttpResponse.json(integrationsFor(companyId));
  }),

  http.post('/api/integrations/:key/connect', async ({ request, params }) => {
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    if (!canChange(request))
      return errorJson(403, 'FORBIDDEN', 'Only an admin can connect systems');
    const s = stateFor(companyId);
    const item = find(s, String(params.key));
    if (!item) return errorJson(404, 'NOT_FOUND', 'We could not find that system');
    // Same body as the server's strict schema: an optional token and where a sign-in page returns to
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const extra = Object.keys(body ?? {}).filter((k) => k !== 'token' && k !== 'returnTo');
    if (
      extra.length > 0 ||
      (body.returnTo !== undefined &&
        body.returnTo !== 'integrations' &&
        body.returnTo !== 'onboarding')
    ) {
      return HttpResponse.json(
        {
          code: 'VALIDATION_ERROR',
          message: 'Check the highlighted fields',
          fields: { returnTo: 'Invalid option' },
        },
        { status: 400 },
      );
    }
    await wait(500);
    item.status = 'connected';
    item.issue = null;
    item.lastSyncAt = nowIso();
    item.autoEveryHours = 6;
    return HttpResponse.json({ integration: item });
  }),

  http.post('/api/integrations/:key/sync', async ({ request, params }) => {
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    if (!canChange(request)) return errorJson(403, 'FORBIDDEN', 'Only an admin can sync systems');
    const s = stateFor(companyId);
    const item = find(s, String(params.key));
    if (!item) return errorJson(404, 'NOT_FOUND', 'We could not find that system');
    if (item.status !== 'connected') {
      return errorJson(422, 'NOT_CONNECTED', 'Connect this system before syncing it');
    }
    await wait(700);
    item.lastSyncAt = nowIso();
    s.lastFullSyncAt = nowIso();
    return HttpResponse.json(item);
  }),

  http.post('/api/integrations/:key/disconnect', async ({ request, params }) => {
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    if (!canChange(request))
      return errorJson(403, 'FORBIDDEN', 'Only an admin can disconnect systems');
    const s = stateFor(companyId);
    const item = find(s, String(params.key));
    if (!item) return errorJson(404, 'NOT_FOUND', 'We could not find that system');
    // As the backend: a system that is already off cannot be disconnected
    if (item.status === 'not-connected') {
      return errorJson(422, 'NOT_CONNECTED', 'This system is not connected');
    }
    await wait(300);
    // As the backend: the saved sign-in goes, the system is off; dates of what came in stay
    item.status = 'not-connected';
    item.issue = null;
    item.autoEveryHours = null;
    return HttpResponse.json(item);
  }),

  http.get('/api/data-checks', async ({ request }) => {
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    await wait(250);
    const s = stateFor(companyId);
    return HttpResponse.json({
      checks: s.checks,
      lastImport: s.lastImport,
    } satisfies DataChecksResponse);
  }),

  http.post('/api/imports/:kind', async ({ request, params }) => {
    const kind = String(params.kind);
    // The setup wizard's own routes
    if (['subscriptions', 'preview', 'apps', 'template', 'templates'].includes(kind))
      return undefined;
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    if (!canChange(request)) return errorJson(403, 'FORBIDDEN', 'Only an admin can upload files');
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return errorJson(400, 'VALIDATION', 'Choose a file');
    if (!/\.(csv|xlsx)$/i.test(file.name)) {
      return errorJson(422, 'UNSUPPORTED_FILE', 'Upload a CSV or Excel file');
    }
    await wait(500);
    const text = /\.csv$/i.test(file.name) ? await file.text() : '';
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
    const body = lines.slice(1);
    if (/\.csv$/i.test(file.name) && body.length === 0) {
      return errorJson(422, 'EMPTY_FILE', 'That file has no rows. Check you chose the right one.');
    }
    const rowsRead = body.length > 0 ? body.length : 120;
    const needsEmail = kind === 'employees' || kind === 'usage';
    const emailsToMatch = needsEmail
      ? body.length > 0
        ? body.filter((l) => !l.split(',')[0]?.includes('@')).length
        : 7
      : 0;
    seq += 1;
    const importId = `imp_${seq}`;
    const summary: ImportSummary = {
      importId,
      fileName: file.name,
      rowsRead,
      columnsMatched: needsEmail ? 3 : 4,
      columnsTotal: needsEmail ? 3 : 4,
      emailsToMatch,
      goodRows: rowsRead - emailsToMatch,
      blocked: null,
    };
    previews.set(importId, {
      ...summary,
      kind,
      source: typeof form.get('source') === 'string' ? String(form.get('source')) : null,
    });
    return HttpResponse.json(summary);
  }),

  http.post('/api/imports/:id/commit', async ({ request, params }) => {
    const id = String(params.id);
    const preview = previews.get(id);
    if (!preview) return undefined; // the setup wizard's imports
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    if (!canChange(request)) return errorJson(403, 'FORBIDDEN', 'Only an admin can import files');
    await wait(400);
    const s = stateFor(companyId);
    if (preview.source) {
      const item = find(s, preview.source);
      if (item) {
        item.lastFileAt = nowIso();
        if (item.status === 'not-connected' || item.status === 'attention') {
          item.status = 'spreadsheet';
          item.issue = null;
        }
      }
    }
    s.lastImport = { id, rows: preview.goodRows, matchedByName: 0 };
    previews.delete(id);
    // As the backend: { added, kind }
    return HttpResponse.json({ added: preview.goodRows, kind: preview.kind });
  }),
];
