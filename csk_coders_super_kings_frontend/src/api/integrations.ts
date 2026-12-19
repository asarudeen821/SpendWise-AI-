import type { TemplateKind } from '@/lib/onboardingOptions';
import { api } from './api';

export type IntegrationGroup = 'finance' | 'procurement' | 'employees' | 'vendor-apis';
export type IntegrationStatus = 'connected' | 'spreadsheet' | 'attention' | 'not-connected';

export interface Integration {
  key: string;
  name: string;
  group: IntegrationGroup;
  status: IntegrationStatus;
  /** What it brings in. */
  description: string;
  /** ISO time of the last sync, for live connections. */
  lastSyncAt: string | null;
  /** ISO time of the last file, for spreadsheets. */
  lastFileAt: string | null;
  /** How often a live connection syncs by itself. */
  autoEveryHours: number | null;
  /** What is wrong, for "Needs attention". */
  issue: string | null;
  /** What kind of file this one takes, for "Upload latest file" and "Upload CSV instead". */
  uploadKind: TemplateKind | null;
  canUploadInstead: boolean;
}

export interface IntegrationsSummary {
  connected: number;
  vendorApps: { withUsage: number; total: number };
  needsAttention: number;
  lastFullSyncAt: string | null;
  nextSyncInHours: number | null;
}

export interface IntegrationsResponse {
  items: Integration[];
  summary: IntegrationsSummary;
}

export interface DataCheck {
  key: 'company' | 'people' | 'duplicates' | 'prices';
  title: string;
  detail: string;
  state: 'passed' | 'attention';
  /** A link to fix it, for "Needs a look". */
  action: { label: string; to: 'subscriptions' } | null;
}

export interface DataChecksResponse {
  checks: DataCheck[];
  /** The last import, shown as the green banner. */
  lastImport: { id: string; rows: number; matchedByName: number } | null;
}

/** What the file looked like once the server read it. Nothing is saved until the import is committed. */
export interface ImportSummary {
  importId: string;
  fileName: string;
  rowsRead: number;
  columnsMatched: number | null;
  columnsTotal: number | null;
  emailsToMatch: number;
  goodRows: number;
  /** The whole file was refused (for example, it belongs to another company). */
  blocked: string | null;
}

export interface ConnectResult {
  /** OAuth: send the person to the provider's sign-in page. */
  redirectUrl?: string;
  /** Connected straight away (a token, or a mock). */
  integration?: Integration;
}

// ---------------------------------------------------------------- reading what the server sends

/** The setup wizard's list (key, name, status DISCONNECTED/CONNECTED/ERROR) may be what comes back; fill the rest in. */
interface RawIntegration extends Partial<Omit<Integration, 'status' | 'group'>> {
  group?: string;
  key: string;
  name: string;
  status?: string;
  connectedAt?: string | null;
}

const GROUP_OF_KEY: Record<string, IntegrationGroup> = {
  'google-workspace': 'vendor-apis',
  'microsoft-365': 'vendor-apis',
  google_workspace: 'vendor-apis',
  microsoft365: 'vendor-apis',
  hr: 'employees',
  finance: 'finance',
};

const STATUS: Record<string, IntegrationStatus> = {
  connected: 'connected',
  spreadsheet: 'spreadsheet',
  attention: 'attention',
  'not-connected': 'not-connected',
  CONNECTED: 'connected',
  CSV: 'spreadsheet',
  NEEDS_ATTENTION: 'attention',
  OFF: 'not-connected',
  ERROR: 'attention',
  DISCONNECTED: 'not-connected',
};

const GROUP: Record<string, IntegrationGroup> = {
  finance: 'finance',
  procurement: 'procurement',
  employees: 'employees',
  'vendor-apis': 'vendor-apis',
  vendor_apis: 'vendor-apis',
};

const toIntegration = (r: RawIntegration): Integration => ({
  key: r.key,
  name: r.name,
  group: GROUP[r.group ?? ''] ?? GROUP_OF_KEY[r.key] ?? 'vendor-apis',
  status: STATUS[r.status ?? ''] ?? 'not-connected',
  description: r.description ?? '',
  lastSyncAt: r.lastSyncAt ?? r.connectedAt ?? null,
  lastFileAt: r.lastFileAt ?? null,
  autoEveryHours: r.autoEveryHours ?? null,
  issue: r.issue ?? null,
  uploadKind: r.uploadKind ?? null,
  canUploadInstead: r.canUploadInstead ?? false,
});

interface RawIntegrations {
  items: RawIntegration[];
  summary?: IntegrationsSummary;
}

export async function getIntegrations(): Promise<IntegrationsResponse> {
  const raw = await api<RawIntegrations | RawIntegration[]>('/integrations');
  const list = Array.isArray(raw) ? raw : raw.items;
  const items = list.map(toIntegration);
  const given = Array.isArray(raw) ? undefined : raw.summary;
  const live = items.filter((i) => i.status === 'connected' || i.status === 'spreadsheet');
  const synced = items
    .map((i) => i.lastSyncAt)
    .filter((x): x is string => x !== null)
    .sort();
  return {
    items,
    summary: given ?? {
      connected: live.length,
      vendorApps: {
        withUsage: items.filter((i) => i.group === 'vendor-apis' && i.status === 'connected')
          .length,
        total: items.filter((i) => i.group === 'vendor-apis').length,
      },
      needsAttention: items.filter((i) => i.status === 'attention').length,
      lastFullSyncAt: synced[0] ?? null,
      nextSyncInHours: null,
    },
  };
}

interface RawCheck {
  key: DataCheck['key'];
  title?: string;
  name?: string;
  detail?: string;
  note?: string;
  state: string;
  action?: DataCheck['action'];
}

export async function getDataChecks(): Promise<DataChecksResponse> {
  const raw = await api<{
    checks: RawCheck[];
    lastImport: { id: string; rows: number; matchedByName?: number } | null;
  }>('/data-checks');
  return {
    checks: raw.checks.map((c) => ({
      key: c.key,
      title: c.title ?? c.name ?? '',
      detail: c.detail ?? c.note ?? '',
      state: c.state === 'PASSED' || c.state === 'passed' ? 'passed' : 'attention',
      action:
        c.action ??
        (c.key === 'prices' && c.state === 'WARN'
          ? { label: 'Add prices', to: 'subscriptions' }
          : null),
    })),
    lastImport: raw.lastImport
      ? {
          id: raw.lastImport.id,
          rows: raw.lastImport.rows,
          matchedByName: raw.lastImport.matchedByName ?? 0,
        }
      : null,
  };
}

/**
 * Connect: an OAuth redirect, or connected straight away. returnTo says which screen the provider's
 * page sends the browser back to (the Integrations screen unless the wizard asks for itself).
 */
export async function connectIntegration(
  key: string,
  options: { returnTo?: 'integrations' | 'onboarding' } = {},
): Promise<ConnectResult> {
  const raw = await api<{ redirectUrl?: string; integration?: RawIntegration }>(
    `/integrations/${encodeURIComponent(key)}/connect`,
    { method: 'POST', body: options.returnTo ? { returnTo: options.returnTo } : {} },
  );
  return {
    redirectUrl: raw.redirectUrl,
    integration: raw.integration ? toIntegration(raw.integration) : undefined,
  };
}

export async function syncIntegration(key: string): Promise<Integration> {
  return toIntegration(
    await api<RawIntegration>(`/integrations/${encodeURIComponent(key)}/sync`, { method: 'POST' }),
  );
}

export async function disconnectIntegration(key: string): Promise<Integration> {
  return toIntegration(
    await api<RawIntegration>(`/integrations/${encodeURIComponent(key)}/disconnect`, {
      method: 'POST',
    }),
  );
}

interface RawPreview {
  importId: string;
  fileName: string;
  /** What the new API sends. */
  rowsRead?: number;
  goodRows?: number;
  columnsMatched?: number;
  columnsTotal?: number;
  emailsToMatch?: number;
  /** What the setup wizard's check sends. */
  rowCount?: number;
  readyCount?: number;
  blocked?: { message: string } | null;
}

/** Checks a file of one kind. `source` is the system it came from, so its "last file" date can move. */
export async function previewImport(
  kind: TemplateKind,
  file: File,
  source?: string,
): Promise<ImportSummary> {
  const body = new FormData();
  body.append('file', file);
  if (source) body.append('source', source);
  const raw = await api<RawPreview>(`/imports/${encodeURIComponent(kind)}`, {
    method: 'POST',
    body,
  });
  return {
    importId: raw.importId,
    fileName: raw.fileName,
    rowsRead: raw.rowsRead ?? raw.rowCount ?? 0,
    columnsMatched: raw.columnsMatched ?? null,
    columnsTotal: raw.columnsTotal ?? null,
    emailsToMatch: raw.emailsToMatch ?? 0,
    goodRows: raw.goodRows ?? raw.readyCount ?? 0,
    blocked: raw.blocked?.message ?? null,
  };
}

/** Saves the good rows of a checked file. */
export const commitUpload = (importId: string) =>
  api<{ added: number }>(`/imports/${encodeURIComponent(importId)}/commit`, {
    method: 'POST',
    body: {},
  });
