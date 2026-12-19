import type {
  ContractCounts,
  ContractFilter,
  ContractListItem,
  ContractListResponse,
  ContractStatus,
  NewContract,
} from '@/api/contracts';
import { formatINR } from '@/lib/formatINR';
import { vendorDetailFor, vendorListFor } from './vendorsData';

/*
 * Mock contracts, as on the Contracts design board: Acme's 8 contracts shown on the board, then
 * 55 more so the figures read 63 contracts, ₹2.61 Cr a year, 4 with the last day to change in
 * 30 days (2 need a decision now), 57 of 63 auto-renew, 5 missing documents.
 * Dates are days from today, like the backend seed, so the countdowns always read the same.
 */

const DAY = 24 * 3600 * 1000;
const NOTICE_WINDOW_DAYS = 30;

interface MockContract {
  id: string;
  appId: string | null;
  appName: string | null;
  vendorId: string;
  vendorName: string;
  reference: string | null;
  /** Days from today. */
  endInDays: number;
  termYears: number;
  noticeDays: number;
  /** A year, in rupees. */
  valuePerYear: number;
  autoRenew: boolean;
  fileName: string | null;
  inApproval: boolean;
  /** Read a contract with AI saves contracts as AI. */
  extractedBy?: 'AI' | 'MANUAL';
}

const board = (
  id: string,
  appName: string,
  vendorName: string,
  reference: string,
  endInDays: number,
  noticeDays: number,
  valuePerYear: number,
  extra: Partial<MockContract> = {},
): MockContract => ({
  id,
  appId: `app-${id}`,
  appName,
  vendorId: `v-${vendorName.toLowerCase().replace(/\W+/g, '-')}`,
  vendorName,
  reference,
  endInDays,
  termYears: 1,
  noticeDays,
  valuePerYear,
  autoRenew: true,
  fileName: null,
  inApproval: false,
  ...extra,
});

/** The 8 rows on the board, in its order. Last day to change = end - notice. */
const BOARD: MockContract[] = [
  board('c-docusign', 'DocuSign Business', 'DocuSign', 'PO-2025-0611', 31, 30, 270_000, {
    fileName: 'DocuSign_2025.pdf',
  }), // tomorrow
  board('c-salesforce', 'Salesforce Sales Cloud', 'Salesforce', 'SF-0418', 42, 30, 4_200_000, {
    fileName: 'SF_Order_Form.pdf',
  }), // in 12 days
  board('c-zoom', 'Zoom Business', 'Zoom', 'PO-2025-0377', 4, 7, 640_000, {
    fileName: 'Zoom_Order_Form_2025.pdf',
    inApproval: true,
  }), // passed
  board(
    'c-adobe',
    'Adobe Creative Cloud',
    'Adobe via Softline',
    'PO-2025-0418',
    11,
    30,
    1_180_000,
    { fileName: 'Adobe_ETLA_2025-26.pdf', inApproval: true },
  ), // passed
  board('c-miro', 'Miro Business', 'Miro', 'Online order', 47, 30, 310_000), // in 17 days, missing
  board('c-figma', 'Figma Organization', 'Figma', 'Online order', 87, 30, 920_000), // missing
  board('c-ea2291', 'Microsoft 365 E3', 'Microsoft', 'EA-2291', 118, 89, 6_930_000, {
    fileName: 'EA-2291.pdf',
    termYears: 3,
    autoRenew: false,
  }), // in 29 days, needs signing
  board('c-jira', 'Jira Software', 'Atlassian', 'AT-7781', 209, 30, 1_620_000, {
    fileName: 'Atlassian_2026.pdf',
  }),
];

const FILLER_VENDORS = [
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

/** Splits `total` into whole rupees in proportion to `weights`, adding up exactly. */
function split(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const parts = weights.map((w) => Math.floor((total * w) / sum));
  parts[0]! += total - parts.reduce((a, b) => a + b, 0);
  return parts;
}

function fillers(
  prefix: string,
  count: number,
  totalPerYear: number,
  opts: { missing: number[]; manual: number[] },
) {
  const values = split(
    totalPerYear,
    Array.from({ length: count }, (_, i) => (i % 5) + 2),
  );
  return values.map((value, i): MockContract => {
    const vendorName = FILLER_VENDORS[i % FILLER_VENDORS.length]!;
    const tier = Math.floor(i / FILLER_VENDORS.length);
    const appName = tier === 0 ? vendorName : `${vendorName} Enterprise`;
    const reference = i % 4 === 3 ? 'Online order' : `PO-2025-${String(700 + i).padStart(4, '0')}`;
    return {
      id: `${prefix}-${i + 1}`,
      appId: `${prefix}-app-${i + 1}`,
      appName,
      vendorId: `${prefix}-v-${i % FILLER_VENDORS.length}`,
      vendorName,
      reference,
      // After the board's rows, so the board's first 8 stay as drawn.
      endInDays: 215 + ((i * 37) % 200),
      termYears: 1,
      noticeDays: 30,
      valuePerYear: value,
      autoRenew: !opts.manual.includes(i),
      fileName: opts.missing.includes(i)
        ? null
        : `${appName.replace(/\W+/g, '_')}_${reference.replace(/\W+/g, '-')}.pdf`,
      inApproval: false,
    };
  });
}

const seedStore = (): Record<string, MockContract[]> => ({
  // ₹2.61 Cr a year in all: ₹1.607 Cr on the board's rows, the rest across 55 more.
  c_acme: [
    ...BOARD,
    ...fillers('c-ac', 55, 26_100_000 - 16_070_000, {
      missing: [10, 20, 30],
      manual: [5, 15, 25, 35, 45],
    }),
  ],
  c_nova: fillers('c-nv', 12, 3_820_000, { missing: [4], manual: [2] }),
});

let store = seedStore();
let seq = 0;

/** Reset between tests. */
export function resetContractsMock() {
  store = seedStore();
  seq = 0;
}

/* ---------- dates and figures ---------- */

const isoIn = (days: number) => {
  const d = new Date(Date.now() + days * DAY);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const money = (value: number) => ({ value, formatted: formatINR(value) });

function statusOf(c: MockContract, daysToNotice: number): ContractStatus {
  if (c.inApproval) return 'IN_APPROVAL';
  if (!c.fileName) return 'DOCUMENT_MISSING';
  if (c.autoRenew && daysToNotice >= 0 && daysToNotice <= NOTICE_WINDOW_DAYS) return 'DECIDE_NOW';
  return 'ACTIVE';
}

function item(c: MockContract): ContractListItem {
  const daysToNotice = c.endInDays - c.noticeDays;
  const endDate = isoIn(c.endInDays);
  return {
    id: c.id,
    reference: c.reference,
    app: c.appId && c.appName ? { id: c.appId, name: c.appName } : null,
    vendor: { id: c.vendorId, name: c.vendorName },
    appName: c.appName,
    vendorName: c.vendorName,
    startDate: isoIn(c.endInDays - c.termYears * 365 + 1),
    endDate,
    renewalDate: endDate,
    noticeDays: c.noticeDays,
    noticeDate: isoIn(daysToNotice),
    daysToNotice,
    value: money(c.valuePerYear * c.termYears),
    valuePerYear: money(c.valuePerYear),
    autoRenew: c.autoRenew,
    hasDocument: c.fileName !== null,
    document: c.fileName ? { fileName: c.fileName } : null,
    status: statusOf(c, daysToNotice),
    extractedBy: c.extractedBy ?? 'MANUAL',
    reviewClause: null,
  };
}

const RANK: Record<ContractStatus, number> = {
  DECIDE_NOW: 0,
  IN_APPROVAL: 1,
  DOCUMENT_MISSING: 2,
  ACTIVE: 2,
};

const MATCHES: Record<ContractFilter, (c: ContractListItem) => boolean> = {
  notice30: (c) => c.daysToNotice >= 0 && c.daysToNotice <= NOTICE_WINDOW_DAYS,
  autoRenew: (c) => c.autoRenew,
  missingDocument: (c) => !c.hasDocument,
  decideNow: (c) => c.status === 'DECIDE_NOW',
  inApproval: (c) => c.status === 'IN_APPROVAL',
};

export function contractListFor(
  companyId: string | null,
  q: { filter: string | null; q: string; limit: number; cursor: string | null },
): ContractListResponse {
  const all = (store[companyId ?? ''] ?? [])
    .map(item)
    .sort((a, b) => RANK[a.status] - RANK[b.status] || a.endDate.localeCompare(b.endDate));
  const count = (f: ContractFilter) => all.filter(MATCHES[f]).length;
  const counts: ContractCounts = {
    all: all.length,
    notice30: count('notice30'),
    autoRenew: count('autoRenew'),
    missingDocument: count('missingDocument'),
    decideNow: count('decideNow'),
    inApproval: count('inApproval'),
  };
  const filter = q.filter && q.filter in MATCHES ? (q.filter as ContractFilter) : null;
  const needle = q.q.trim().toLowerCase();
  const filtered = all.filter(
    (c) =>
      (!filter || MATCHES[filter](c)) &&
      (!needle || [c.appName, c.vendorName, c.reference].join(' ').toLowerCase().includes(needle)),
  );
  const offset = q.cursor ? Number(q.cursor) || 0 : 0;
  const next = offset + q.limit;
  return {
    items: filtered.slice(offset, next),
    nextCursor: next < filtered.length ? String(next) : null,
    total: filtered.length,
    counts,
    summary: {
      contracts: all.length,
      valuePerYear: money(all.reduce((s, c) => s + c.valuePerYear.value, 0)),
      noticeIn30Days: counts.notice30,
      decideNow: counts.decideNow,
      autoRenew: counts.autoRenew,
      missingDocument: counts.missingDocument,
    },
  };
}

const find = (companyId: string | null, id: string) =>
  (store[companyId ?? ''] ?? []).find((c) => c.id === id);

export function createContractMock(
  companyId: string | null,
  body: NewContract,
): ContractListItem | null {
  const vendor = vendorListFor(companyId, '').items.find((v) => v.id === body.vendorId);
  if (!vendor) return null;
  const app = body.appId
    ? vendorDetailFor(companyId, body.vendorId)?.apps.find((a) => a.id === body.appId)
    : null;
  const days = (iso: string) =>
    Math.round((new Date(`${iso}T00:00:00`).getTime() - new Date(isoIn(0)).getTime()) / DAY);
  const endInDays = days(body.endDate);
  const termYears = Math.max(1, Math.round((endInDays - days(body.startDate)) / 365));
  seq += 1;
  const c: MockContract = {
    id: `c-new-${seq}`,
    appId: app?.id ?? null,
    appName: app?.name ?? null,
    vendorId: vendor.id,
    vendorName: vendor.name,
    reference: body.reference ?? null,
    endInDays,
    termYears,
    noticeDays: body.noticeDays,
    valuePerYear: Math.round((body.value / termYears) * 100) / 100,
    autoRenew: body.autoRenew,
    fileName: null,
    inApproval: false,
  };
  const key = companyId ?? '';
  store[key] = [...(store[key] ?? []), c];
  return item(c);
}

export function attachFileMock(
  companyId: string | null,
  id: string,
  fileName: string,
): ContractListItem | null {
  const c = find(companyId, id);
  if (!c) return null;
  c.fileName = fileName;
  return item(c);
}

/** null: no such contract; 'missing': it has no document. */
export function fileLinkMock(companyId: string | null, id: string) {
  const c = find(companyId, id);
  if (!c) return null;
  if (!c.fileName) return 'missing' as const;
  return {
    url: `/api/contract-files/mock.${encodeURIComponent(id)}`,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    fileName: c.fileName,
  };
}

/** A one-page PDF for the mock document link. */
export function mockPdf(title: string): string {
  const text = `BT /F1 18 Tf 72 760 Td (${title.replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, '')}) Tj ET`;
  return [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${text.length} >> stream\n${text}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    'trailer << /Root 1 0 R >>',
    '%%EOF',
  ].join('\n');
}

/** Read a contract with AI: the contract a checked reading becomes, with the read file as its document. */
export function createFromJobMock(
  companyId: string | null,
  input: {
    appId: string;
    appName: string;
    vendorName: string;
    startDate: string;
    endDate: string;
    noticeDays: number;
    value: number;
    autoRenew: boolean;
    fileName: string;
  },
): ContractListItem {
  const days = (iso: string) =>
    Math.round((new Date(`${iso}T00:00:00`).getTime() - new Date(isoIn(0)).getTime()) / DAY);
  const endInDays = days(input.endDate);
  const termYears = Math.max(1, Math.round((endInDays - days(input.startDate)) / 365));
  seq += 1;
  const c: MockContract = {
    id: `c-ai-${seq}`,
    appId: input.appId,
    appName: input.appName,
    vendorId: `v-${input.vendorName.toLowerCase().replace(/\W+/g, '-')}`,
    vendorName: input.vendorName,
    reference: null,
    endInDays,
    termYears,
    noticeDays: input.noticeDays,
    valuePerYear: Math.round((input.value / termYears) * 100) / 100,
    autoRenew: input.autoRenew,
    fileName: input.fileName,
    inApproval: false,
    extractedBy: 'AI',
  };
  const key = companyId ?? '';
  store[key] = [...(store[key] ?? []), c];
  return item(c);
}
