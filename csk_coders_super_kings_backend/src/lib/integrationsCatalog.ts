import type { ImportKind } from '../models/ImportBatch';

export const INTEGRATION_GROUPS = ['finance', 'procurement', 'employees', 'vendor_apis'] as const;
export type IntegrationGroup = (typeof INTEGRATION_GROUPS)[number];

export interface CatalogEntry {
  key: string;
  name: string;
  group: IntegrationGroup;
  /** What it brings in, in plain words. */
  description: string;
  /** How the person connects it. OAuth ones go through the provider's sign-in page. */
  auth: 'oauth' | 'token';
  oauthProvider?: 'google' | 'microsoft';
  capabilities: string[];
  /** The kind of file that can feed it instead ("Upload CSV instead"). */
  uploadKind: ImportKind;
}

export const CATALOG: readonly CatalogEntry[] = [
  { key: 'zoho_books', name: 'Zoho Books', group: 'finance', description: 'Bills paid and invoices by vendor', auth: 'token', capabilities: ['invoices'], uploadKind: 'invoices' },
  { key: 'tally', name: 'Tally Prime', group: 'finance', description: 'Payments and ledgers by vendor', auth: 'token', capabilities: ['invoices'], uploadKind: 'invoices' },
  { key: 'cards', name: 'Company cards', group: 'finance', description: 'Card and expense lines that show software bought outside procurement', auth: 'token', capabilities: ['invoices', 'discovery'], uploadKind: 'invoices' },
  { key: 'procurement', name: 'Procurement system', group: 'procurement', description: 'Purchase orders, contracts and seat requests', auth: 'token', capabilities: ['subscriptions'], uploadKind: 'subscriptions' },
  { key: 'keka', name: 'Keka HR', group: 'employees', description: 'Who works here, who left or moved team', auth: 'token', capabilities: ['people'], uploadKind: 'people' },
  { key: 'bamboohr', name: 'BambooHR', group: 'employees', description: 'Joiners, leavers and departments', auth: 'token', capabilities: ['people'], uploadKind: 'people' },
  { key: 'okta', name: 'Okta', group: 'employees', description: 'Who signs in to which app', auth: 'token', capabilities: ['people', 'usage'], uploadKind: 'licences' },
  { key: 'google_workspace', name: 'Google Workspace', group: 'vendor_apis', description: 'People, seats and last sign-in', auth: 'oauth', oauthProvider: 'google', capabilities: ['people', 'usage'], uploadKind: 'licences' },
  { key: 'microsoft365', name: 'Microsoft 365', group: 'vendor_apis', description: 'Licences and last activity', auth: 'oauth', oauthProvider: 'microsoft', capabilities: ['people', 'usage'], uploadKind: 'licences' },
  { key: 'slack', name: 'Slack', group: 'vendor_apis', description: 'Seats and last active day', auth: 'token', capabilities: ['usage'], uploadKind: 'licences' },
  { key: 'zoom', name: 'Zoom', group: 'vendor_apis', description: 'Licences and meetings hosted', auth: 'token', capabilities: ['usage'], uploadKind: 'licences' },
  { key: 'salesforce', name: 'Salesforce', group: 'vendor_apis', description: 'Licences and last login', auth: 'token', capabilities: ['usage'], uploadKind: 'licences' },
  { key: 'adobe', name: 'Adobe', group: 'vendor_apis', description: 'Licences and last launch', auth: 'token', capabilities: ['usage'], uploadKind: 'licences' },
];

export const INTEGRATION_KEYS = CATALOG.map((c) => c.key) as [string, ...string[]];
export const catalogEntry = (key: string) => CATALOG.find((c) => c.key === key);
