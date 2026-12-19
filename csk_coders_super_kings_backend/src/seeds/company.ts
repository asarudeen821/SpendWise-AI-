import crypto from 'crypto';
import { simplePdf } from '../lib/pdf';
import type { TenantDb } from '../lib/tenant';
import { App, AppSeat, Contract, ContractFile, Department, Employee, Saving, SpendRecord, Vendor } from '../models';
import type { AccountManager } from '../models/Vendor';
import { acmeSavings, split, type SavingSpec } from './plan';

// One company's business data. Kept apart from seed.ts (which runs when imported) so tests can seed too.

const DAY = 24 * 3600 * 1000;

const FILLER_VENDORS = [
  'Slack', 'Google Workspace', 'HubSpot', 'GitHub', 'GitLab', 'Lucid', 'Asana', 'Monday.com', 'Webex', 'Dropbox',
  'Box', 'Okta', 'Datadog', 'New Relic', 'PagerDuty', 'Snowflake', 'Tableau', 'Workday', 'ServiceNow', 'Zendesk',
  'Intercom', 'Twilio', 'AWS Marketplace', 'Airtable', 'Smartsheet', '1Password', 'CrowdStrike', 'Zscaler',
  'Freshworks', 'Mixpanel', 'Segment', 'LaunchDarkly', 'Postman',
];
const CATEGORIES = ['Collaboration', 'CRM', 'Engineering', 'Design', 'Security', 'Analytics', 'HR', 'Support'];
const DEPARTMENTS = ['Engineering', 'Sales', 'Marketing', 'Finance', 'HR', 'Operations', 'Support', 'Product'];

export interface PlannedApp {
  name: string;
  cost: number; // INR a year
  seats: number;
  /** Seats in use; default: the company's usage rate. */
  used?: number;
  renewInDays: number;
}

export interface PlannedVendor {
  name: string;
  category: string;
  website: string;
  accountManager: AccountManager;
  /** Year-on-year growth, newest first: [this year vs last, last vs the one before, ...] (3 values). */
  growth: [number, number, number];
  apps: PlannedApp[];
  contract: {
    reference: string;
    years: number;
    /** Notice period in days (default 30). Picked so the countdowns read as on the Contracts board. */
    noticeDays?: number;
    /** Renews on its own (default: true for planned contracts). */
    autoRenew?: boolean;
    /** A change is waiting for approval. */
    inApproval?: boolean;
    /** File name of the signed document; null = missing (default: '<reference>.pdf'). */
    document?: string | null;
  };
}

const am = (name: string, email: string): AccountManager => ({ name, email, phone: null });

/**
 * Acme's biggest vendors, as on the Vendors design board (yearly spend, change, renewal dates).
 */
export const ACME_VENDOR_PLAN: PlannedVendor[] = [
  {
    name: 'Microsoft', category: 'Collaboration', website: 'microsoft.com',
    accountManager: am('Ritu Sharma', 'ritu.s@partner.example'),
    growth: [6.93 / 6.54 - 1, 6.54 / 6.1 - 1, 6.1 / 5.51 - 1],
    apps: [
      { name: 'Microsoft 365 E3', cost: 6_400_000, seats: 1650, used: 1624, renewInDays: 117 },
      { name: 'Teams Premium', cost: 530_000, seats: 150, renewInDays: 117 },
    ],
    contract: { reference: 'Enterprise agreement EA-2291', years: 3, noticeDays: 89, autoRenew: false, document: 'EA-2291.pdf' },
  },
  {
    name: 'Salesforce', category: 'CRM', website: 'salesforce.com',
    accountManager: am('Arjun Mehta', 'arjun.m@partner.example'),
    growth: [0.08, 0.07, 0.09],
    apps: [{ name: 'Sales Cloud', cost: 4_200_000, seats: 310, renewInDays: 41 }],
    contract: { reference: 'Master subscription agreement MSA-1187', years: 1, noticeDays: 29, document: 'SF_Order_Form.pdf' },
  },
  {
    name: 'Atlassian', category: 'Engineering', website: 'atlassian.com',
    accountManager: am('Neha Kapoor', 'neha.k@partner.example'),
    growth: [0.04, 0.06, 0.05],
    apps: [
      { name: 'Jira', cost: 1_330_000, seats: 300, renewInDays: 208 },
      { name: 'Confluence', cost: 880_000, seats: 300, renewInDays: 208 },
    ],
    contract: { reference: 'Cloud subscription AT-5520', years: 1, noticeDays: 30, document: 'Atlassian_2026.pdf' },
  },
  {
    name: 'Adobe', category: 'Design', website: 'adobe.com',
    accountManager: am('Sameer Rao', 'sameer.r@partner.example'),
    growth: [0, 0.03, 0.02],
    apps: [
      { name: 'Creative Cloud for teams', cost: 870_000, seats: 60, renewInDays: 10 },
      { name: 'Creative Cloud Pro', cost: 470_000, seats: 45, renewInDays: 129 },
    ],
    contract: { reference: 'VIP agreement VIP-3301', years: 1, noticeDays: 30, inApproval: true, document: 'Adobe_ETLA_2025-26.pdf' },
  },
  {
    name: 'Figma', category: 'Design', website: 'figma.com',
    accountManager: am('Ananya Iyer', 'ananya.i@partner.example'),
    growth: [0.15, 0.2, 0.25],
    apps: [{ name: 'Figma Organization', cost: 920_000, seats: 85, renewInDays: 86 }],
    contract: { reference: 'Order form FIG-0412', years: 1, noticeDays: 30, document: null },
  },
  {
    name: 'Zoom', category: 'Collaboration', website: 'zoom.us',
    accountManager: am('Karan Malhotra', 'karan.m@partner.example'),
    growth: [-0.12, -0.05, 0.02],
    apps: [{ name: 'Zoom Business', cost: 640_000, seats: 250, renewInDays: 3 }],
    contract: { reference: 'Order form ZM-7781', years: 1, noticeDays: 7, inApproval: true, document: 'Zoom_Order_Form_2025.pdf' },
  },
  {
    name: 'Miro', category: 'Collaboration', website: 'miro.com',
    accountManager: am('Pooja Nair', 'pooja.n@partner.example'),
    growth: [0, 0.1, 0.15],
    apps: [{ name: 'Miro Business', cost: 310_000, seats: 120, renewInDays: 46 }],
    contract: { reference: 'Order form MR-2203', years: 1, noticeDays: 29, document: null },
  },
  {
    name: 'DocuSign', category: 'Operations', website: 'docusign.com',
    accountManager: am('Vikram Desai', 'vikram.d@partner.example'),
    growth: [0.03, 0.04, 0.03],
    apps: [{ name: 'DocuSign Business', cost: 270_000, seats: 40, renewInDays: 30 }],
    contract: { reference: 'Order form DS-5510', years: 1, noticeDays: 29, document: 'DocuSign_2025.pdf' },
  },
];

export interface CompanySpec {
  slug: string;
  people: number;
  apps: number;
  vendors: number;
  seats: number;
  usedPct: number;
  spend: number; // INR per year
  /** Exact rupee amounts in the order given; status/proof place each idea in the savings funnel. */
  savings: SavingSpec[];
  appOwnerId?: string;
  /** Named vendors first; the rest of vendors, apps, seats and spend are filled in to match the totals. */
  plan?: PlannedVendor[];
  /** Extra support agreements for the first N filler vendors (Acme: 41 + 22 = 63 contracts). */
  extraContracts?: number;
}

export const acmeSpec = (appOwnerId?: string): CompanySpec => ({
  slug: 'acme', people: 4210, apps: 86, vendors: 41, seats: 4180, usedPct: 0.82,
  spend: 28_400_000, // ₹2.84 Cr
  savings: acmeSavings(), // ₹38.6 L
  appOwnerId,
  plan: ACME_VENDOR_PLAN,
  extraContracts: 22,
});

async function chunked<T>(rows: T[], size: number, fn: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const SAVING_TYPES = ['UNUSED_SEATS', 'DUPLICATE_APP', 'RENEWAL_NEGOTIATION', 'DOWNGRADE_PLAN'] as const;
const SAVING_TITLE: Record<(typeof SAVING_TYPES)[number], (app: string) => string> = {
  UNUSED_SEATS: (app) => `Reclaim unused ${app} seats`,
  DUPLICATE_APP: (app) => `Consolidate ${app} with a tool that does the same job`,
  RENEWAL_NEGOTIATION: (app) => `Negotiate the ${app} renewal`,
  DOWNGRADE_PLAN: (app) => `Move ${app} to a cheaper plan`,
};

export async function seedCompany(db: TenantDb, spec: CompanySpec, now = Date.now()) {
  const domain = `${spec.slug}.example`;
  const plan = spec.plan ?? [];

  const departments = await db.insertMany(
    Department,
    DEPARTMENTS.map((name) => ({ name })),
  );

  const employeeRows = Array.from({ length: spec.people }, (_, i) => ({
    departmentId: departments[i % departments.length].id,
    name: `Person ${String(i + 1).padStart(4, '0')}`,
    email: `p${String(i + 1).padStart(4, '0')}@${domain}`,
    // every 40th person has left, but may still hold seats
    status: i % 40 === 39 ? ('INACTIVE' as const) : ('ACTIVE' as const),
  }));
  const employees: Employee[] = [];
  await chunked(employeeRows, 1000, async (part) => employees.push(...(await db.insertMany(Employee, part))));

  /* Vendors: the plan first, then fillers. */
  const fillerVendorCount = spec.vendors - plan.length;
  const vendors = await db.insertMany(Vendor, [
    ...plan.map((p) => ({
      name: p.name, category: p.category, website: p.website, accountManager: p.accountManager,
      contactEmail: p.accountManager.email,
    })),
    ...Array.from({ length: fillerVendorCount }, (_, j) => ({
      name: FILLER_VENDORS[j % FILLER_VENDORS.length] + (j >= FILLER_VENDORS.length ? ` ${Math.floor(j / FILLER_VENDORS.length) + 1}` : ''),
      category: CATEGORIES[j % CATEGORIES.length],
      contactEmail: `accounts@vendor${j + 1}.example`,
    })),
  ]);

  /* Apps: planned apps exactly; the rest share what is left of spend and seats. */
  interface AppRow { vendorIdx: number; name: string; cost: number; seats: number; used?: number; renewInDays: number; growth: number[] }
  const rows: AppRow[] = plan.flatMap((p, vi) => p.apps.map((a) => ({ vendorIdx: vi, ...a, growth: p.growth })));
  const fillerApps = spec.apps - rows.length;
  const fillerCosts = split(
    spec.spend - rows.reduce((s, r) => s + r.cost, 0),
    Array.from({ length: fillerApps }, (_, i) => (plan.length ? (i % 3) + 3 : ((i * 7) % 11) + 1)),
  );
  const fillerSeats = split(spec.seats - rows.reduce((s, r) => s + r.seats, 0), new Array(fillerApps).fill(1));
  for (let i = 0; i < fillerApps; i++) {
    const j = i % fillerVendorCount;
    const tier = Math.floor(i / fillerVendorCount);
    const vName = vendors[plan.length + j].name;
    const g = ((j * 7) % 17 - 5) / 100; // -5% .. +11% a year
    rows.push({
      vendorIdx: plan.length + j,
      name: tier === 0 ? vName : `${vName} ${tier === 1 ? 'Enterprise' : tier === 2 ? 'Add-on' : `Add-on ${tier - 1}`}`,
      cost: fillerCosts[i],
      seats: fillerSeats[i],
      renewInDays: (plan.length ? 61 : 0) + ((i * 13) % 300),
      growth: [g, g, g],
    });
  }

  const used = rows.map((r) => r.used ?? Math.min(r.seats, Math.round(r.seats * spec.usedPct)));
  const pinned = rows.map((r) => r.used !== undefined);
  let diff = Math.round(spec.seats * spec.usedPct) - used.reduce((a, b) => a + b, 0);
  for (let i = 0; diff !== 0; i = (i + 1) % rows.length) {
    if (pinned[i]) continue;
    if (diff > 0 && used[i] < rows[i].seats) { used[i]++; diff--; }
    else if (diff < 0 && used[i] > 0) { used[i]--; diff++; }
  }

  const apps = await db.insertMany(
    App,
    rows.map((r, i) => ({
      vendorId: vendors[r.vendorIdx].id,
      ownerUserId: spec.appOwnerId && i < 10 ? spec.appOwnerId : null,
      name: r.name,
      category: vendors[r.vendorIdx].category,
      annualCost: r.cost,
      seatsPurchased: r.seats,
      seatsUsed: used[i],
      renewalDate: isoDay(now + r.renewInDays * DAY),
    })),
  );

  // Kept in step with the apps for older readers of vendors.annualSpend.
  const vendorSpend = new Array(vendors.length).fill(0);
  rows.forEach((r) => { vendorSpend[r.vendorIdx] += r.cost; });
  await Vendor.bulkWrite(
    vendors.map((v, i) => ({ updateOne: { filter: { _id: v.id }, update: { $set: { annualSpend: vendorSpend[i] } } } })),
  );

  // One AppSeat per *used* seat; the rest of the purchased seats are unused.
  const seats: Record<string, unknown>[] = [];
  apps.forEach((app, i) => {
    for (let j = 0; j < used[i]; j++) {
      seats.push({
        appId: app.id,
        employeeId: employees[(i * 37 + j) % employees.length].id,
        lastActiveAt: new Date(now - (j % 20 === 0 ? 45 : (j * 7) % 30) * DAY),
      });
    }
  });
  await chunked(seats, 1000, (part) => db.insertMany(AppSeat, part));

  // Monthly invoices for 4 years.
  const d = new Date(now);
  const months = Array.from({ length: 48 }, (_, k) =>
    new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 48 + k, 1)).toISOString().slice(0, 10),
  );
  const spend: Record<string, unknown>[] = [];
  apps.forEach((app, i) => {
    const r = rows[i];
    const years = [r.cost];
    for (let k = 0; k < 3; k++) years.push(Math.round(years[k] / (1 + r.growth[k])));
    years.reverse().forEach((amount, y) => {
      split(amount, new Array(12).fill(1)).forEach((a, k) =>
        spend.push({ appId: app.id, vendorId: app.vendorId, amount: a, periodStart: months[y * 12 + k] }),
      );
    });
  });
  await chunked(spend, 1000, (part) => db.insertMany(SpendRecord, part));

  // Contracts & ContractFiles
  const contracts: { id: string; reference: string; endDate: string; fileKey: string | null; fileName: string | null }[] = [];
  const contractRows: Record<string, unknown>[] = [];
  const withDocument = (reference: string, document: string | null | undefined) => {
    const fileName = document === undefined ? `${reference.replace(/[^\w.-]+/g, '_')}.pdf` : document;
    return { _id: crypto.randomUUID(), fileKey: fileName ? crypto.randomUUID() : null, fileName };
  };
  vendors.forEach((v, vi) => {
    const own = apps.filter((a) => a.vendorId === v.id);
    if (own.length === 0) return;
    const first = [...own].sort((a, b) => (a.renewalDate! < b.renewalDate! ? -1 : 1))[0];
    const p = plan[vi];
    const years = p?.contract.years ?? 1;
    const end = Date.parse(`${first.renewalDate}T00:00:00Z`);
    const reference = p?.contract.reference ?? `Order form OF-${2000 + vi}`;
    const doc = withDocument(reference, p?.contract.document);
    contracts.push({ id: doc._id, fileKey: doc.fileKey, fileName: doc.fileName, reference, endDate: first.renewalDate! });
    contractRows.push({
      ...doc,
      vendorId: v.id,
      appId: first.id,
      reference,
      startDate: isoDay(end - years * 365 * DAY + DAY),
      endDate: first.renewalDate,
      value: own.reduce((s, a) => s + a.annualCost, 0) * years,
      autoRenew: p ? (p.contract.autoRenew ?? true) : vi % 3 === 0,
      noticeDays: p?.contract.noticeDays ?? 30,
      inApproval: p?.contract.inApproval ?? false,
    });
    const fillerIdx = vi - plan.length;
    if (fillerIdx >= 0 && fillerIdx < (spec.extraContracts ?? 0)) {
      const ref = `Support agreement SA-${3000 + vi}`;
      const sdoc = withDocument(ref, fillerIdx < 3 ? null : undefined);
      const endDate = isoDay(now + 430 * DAY);
      contracts.push({ id: sdoc._id, fileKey: sdoc.fileKey, fileName: sdoc.fileName, reference: ref, endDate });
      contractRows.push({
        ...sdoc,
        vendorId: v.id,
        appId: null,
        reference: ref,
        startDate: isoDay(now - 300 * DAY),
        endDate,
        value: 0,
        autoRenew: true,
        noticeDays: 30,
      });
    }
  });
  await db.insertMany(Contract, contractRows);
  const files = contracts
    .filter((c) => c.fileKey)
    .map((c) => {
      const data = simplePdf(c.reference, [`Signed copy: ${c.fileName}`, `Ends ${c.endDate}`, 'Sample document created by the SpendWise demo seed.']);
      return {
        _id: c.fileKey!,
        contractId: c.id,
        fileName: c.fileName!,
        mimeType: 'application/pdf',
        sizeBytes: data.length,
        data,
      };
    });
  await chunked(files, 200, (part) => db.insertMany(ContractFile, part));

  await db.insertMany(
    Saving,
    spec.savings.map((sv, i) => {
      const app = apps[(i * 5) % apps.length];
      const type = SAVING_TYPES[i % SAVING_TYPES.length];
      return {
        appId: app.id,
        type,
        title: SAVING_TITLE[type](app.name),
        amount: sv.amount,
        status: sv.status ?? 'OPEN',
        proofAttachedAt: sv.proof ? new Date(now - 3 * DAY) : null,
      };
    }),
  );

  return {
    people: employees.length,
    apps: apps.length,
    vendors: vendors.length,
    contracts: contracts.length,
    seats: rows.reduce((a, r) => a + r.seats, 0),
    usedPct: used.reduce((a, b) => a + b, 0) / spec.seats,
    spend: rows.reduce((a, r) => a + r.cost, 0),
    savings: spec.savings.reduce((a, b) => a + b.amount, 0),
  };
}
