import { delay, http, HttpResponse } from 'msw';
import type {
  CatalogueApp,
  CheckState,
  ManualCheck,
  ManualCheckResult,
  ManualKind,
  ManualValues,
  MissingPrice,
  Person,
} from '@/api/manual';
import { readDayInput } from '@/lib/dateInput';
import { env } from '@/lib/env';
import { formatDate } from '@/lib/formatDate';
import { formatINR } from '@/lib/formatINR';
import { mockAccounts } from './data';

/*
 * Mock "Add data manually": GET /api/subscriptions/missing-prices, PATCH /api/subscriptions/prices,
 * GET /api/catalogue/apps, GET /api/people/lookup, POST /api/manual/:kind/check and POST /api/manual/:kind.
 */

const errorJson = (status: number, code: string, message: string) =>
  HttpResponse.json({ code, message }, { status });
const wait = (ms: number) => delay(env.isTest ? 0 : ms);

const CATALOGUE: CatalogueApp[] = [
  { name: 'Miro', vendor: 'Miro Inc.', category: 'Collaboration' },
  { name: 'Slack', vendor: 'Slack Technologies', category: 'Collaboration' },
  { name: 'Zoom', vendor: 'Zoom Video Communications', category: 'Collaboration' },
  { name: 'Notion', vendor: 'Notion Labs', category: 'Collaboration' },
  { name: 'Loom', vendor: 'Atlassian', category: 'Collaboration' },
  { name: 'Figma', vendor: 'Figma Inc.', category: 'Design' },
  { name: 'Canva', vendor: 'Canva Pty', category: 'Design' },
  { name: 'Asana', vendor: 'Asana Inc.', category: 'Collaboration' },
  { name: 'Jira', vendor: 'Atlassian', category: 'Engineering' },
  { name: 'Salesforce Sales Cloud', vendor: 'Salesforce', category: 'Sales' },
  { name: 'Dropbox', vendor: 'Dropbox Inc.', category: 'Collaboration' },
];

const PEOPLE: Person[] = [
  { email: 'meera@acme.example', name: 'Meera Iyer', department: 'Design', role: 'App owner' },
  { email: 'kavya@acme.example', name: 'Kavya Lakshmi', department: 'Finance', role: 'Finance' },
  {
    email: 'priya@acme.example',
    name: 'Priya Nair',
    department: 'Procurement',
    role: 'Procurement',
  },
  { email: 'dev@acme.example', name: 'Dev Kumar', department: 'IT', role: 'Admin' },
  { email: 'arjun@acme.example', name: 'Arjun Rao', department: 'Engineering', role: null },
];

interface Existing {
  id: string;
  name: string;
  vendor: string;
  source: string;
  seats: number;
  renewsOn: string;
}
const EXISTING_SUBSCRIPTIONS: Existing[] = [
  {
    id: 'sub_miro',
    name: 'Miro Business',
    vendor: 'Miro Inc.',
    source: 'Corporate cards',
    seats: 118,
    renewsOn: '2027-02-28',
  },
];
const EXISTING_INVOICES = ['INV-1001'];
const EXISTING_CONTRACTS = ['PO-2201'];

const seedPrices = (): MissingPrice[] => [
  {
    id: 'sub_loom',
    app: 'Loom Business',
    seats: 45,
    renewsOn: '2027-03-18',
    billingCycle: 'monthly',
  },
  {
    id: 'sub_notion',
    app: 'Notion Plus',
    seats: 60,
    renewsOn: '2027-06-02',
    billingCycle: 'yearly',
  },
];

const prices = new Map<string, MissingPrice[]>();
const saved = new Map<string, ManualValues[]>();
export function resetManualMock() {
  prices.clear();
  saved.clear();
}
const pricesFor = (companyId: string) => {
  let list = prices.get(companyId);
  if (!list) prices.set(companyId, (list = seedPrices()));
  return list;
};

function companyOf(request: Request): string | Response {
  if (!request.headers.get('Authorization')?.startsWith('Bearer mock-access.'))
    return errorJson(401, 'UNAUTHORIZED', 'Not signed in');
  const id = request.headers.get('X-Merchant-Id');
  return id ?? errorJson(400, 'NO_COMPANY', 'Pick a company first');
}

const companyName = (companyId: string) => {
  for (const a of Object.values(mockAccounts)) {
    const m = a.memberships.find((x) => x.companyId === companyId);
    if (m) return m.name;
  }
  return 'your company';
};

const emailOf = (request: Request): string => {
  try {
    return atob(request.headers.get('Authorization')?.split('.')[1] ?? '');
  } catch {
    return '';
  }
};
/** Which kinds each mock account may add, like the real roles. */
const allowedKinds = (email: string): ManualKind[] =>
  email.startsWith('finance@')
    ? ['invoice']
    : email.startsWith('viewer@')
      ? []
      : ['subscription', 'employee', 'usage', 'invoice', 'contract'];

const row = (key: string, label: string, state: CheckState, note: string): ManualCheck => ({
  key,
  label,
  state,
  note,
});

const dayState = (
  label: string,
  raw: string | undefined,
  required: boolean,
): ManualCheck | null => {
  if (!raw || raw.trim() === '')
    return required ? row('dates', 'Dates valid', 'warn', `${label} is not filled in yet`) : null;
  const r = readDayInput(raw);
  return 'iso' in r
    ? null
    : row('dates', 'Dates valid', 'error', `${label} ${raw} isn't a real date`);
};

const personNote = (email: string | undefined) => {
  const p = PEOPLE.find((x) => x.email === (email ?? '').trim().toLowerCase());
  return p;
};

export function checkFor(kind: ManualKind, v: ManualValues, companyId: string): ManualCheckResult {
  const company = row(
    'company',
    'Right company',
    'ok',
    `Will be saved to ${companyName(companyId)}`,
  );
  const facts: ManualCheckResult['facts'] = {};
  let duplicate: ManualCheckResult['duplicate'] = null;
  const checks: ManualCheck[] = [company];

  if (kind === 'subscription') {
    const dates = [
      dayState('Renewal date', v.renewalDate, true),
      dayState('Start date', v.startDate, false),
    ].find((c) => c?.state === 'error');
    const renew =
      v.renewalDate && 'iso' in readDayInput(v.renewalDate)
        ? (readDayInput(v.renewalDate) as { iso: string }).iso
        : null;
    checks.push(
      dates ??
        row(
          'dates',
          'Dates valid',
          renew ? 'ok' : 'warn',
          renew ? `Renewal date ${formatDate(renew)}` : 'Renewal date is not filled in yet',
        ),
    );
    const price = Number((v.price ?? '').replace(/,/g, ''));
    checks.push(
      price > 0
        ? row(
            'price',
            'Price present',
            'ok',
            `₹${price.toLocaleString('en-IN')} per seat a ${v.cycle === 'yearly' ? 'year' : 'month'}`,
          )
        : row('price', 'Price present', 'warn', 'No price yet. Savings for this app are skipped.'),
    );
    const owner = personNote(v.ownerEmail);
    checks.push(
      owner
        ? row(
            'owner',
            'Owner matched',
            'ok',
            `${owner.email} → ${owner.name} (${owner.department ?? 'no team'})`,
          )
        : row(
            'owner',
            'Owner matched',
            'warn',
            (v.ownerEmail ?? '').trim() ? 'No one has this email yet' : 'No owner yet',
          ),
    );
    const name = (v.name ?? '').trim().toLowerCase();
    const same =
      name.length >= 3
        ? EXISTING_SUBSCRIPTIONS.find(
            (e) =>
              e.name.toLowerCase().startsWith(name) ||
              name.startsWith(e.name.toLowerCase().split(' ')[0] ?? '~'),
          )
        : undefined;
    if (same) {
      checks.push(
        row('duplicates', 'Duplicates', 'warn', `Looks like ${same.name}, already listed`),
      );
      duplicate = {
        id: same.id,
        name: same.name,
        summary: `${same.name} is already listed (from ${same.source}, ${same.seats} seats, renews ${formatDate(same.renewsOn)}).`,
      };
    } else checks.push(row('duplicates', 'Duplicates', 'ok', 'Not listed yet'));
  }

  if (kind === 'employee') {
    const d = v.status === 'left' ? dayState('Leaving date', v.leavingDate, true) : null;
    checks.push(
      d ??
        row(
          'dates',
          'Dates valid',
          'ok',
          v.status === 'left' && v.leavingDate ? `Left on ${v.leavingDate}` : 'No dates to check',
        ),
    );
    const email = (v.workEmail ?? '').trim().toLowerCase();
    const found = PEOPLE.find((p) => p.email === email);
    if (found) {
      checks.push(row('email', 'Email unique', 'warn', `${found.name} already has this email`));
      duplicate = {
        id: `emp_${found.email}`,
        name: found.name,
        summary: `${found.name} is already in your company (${found.department ?? 'no team'}).`,
      };
    } else checks.push(row('email', 'Email unique', 'ok', 'No one has this email yet'));
    facts.seatsHeld = v.status === 'left' ? (found ? 4 : 0) : undefined;
    checks.push(
      v.status === 'left'
        ? row(
            'seats',
            'Still holds seats',
            (facts.seatsHeld ?? 0) > 0 ? 'warn' : 'ok',
            (facts.seatsHeld ?? 0) > 0
              ? `Holds ${facts.seatsHeld} seats. They will be freed up.`
              : 'Holds no seats',
          )
        : row('seats', 'Still holds seats', 'ok', 'Only matters for people who have left'),
    );
  }

  if (kind === 'usage') {
    checks.push(
      dayState('Last active', v.lastActive, true) ??
        row(
          'dates',
          'Dates valid',
          'ok',
          `Last active ${formatDate((readDayInput(v.lastActive ?? '') as { iso: string }).iso)}`,
        ),
    );
    const p = personNote(v.userEmail);
    checks.push(
      p
        ? row('owner', 'Owner matched', 'ok', `${p.email} → ${p.name}`)
        : row('owner', 'Owner matched', 'warn', 'No one has this email yet'),
    );
    const app = CATALOGUE.find((a) => a.name.toLowerCase() === (v.app ?? '').trim().toLowerCase());
    checks.push(
      app
        ? row('duplicates', 'Duplicates', 'ok', 'No earlier entry for this day')
        : row('duplicates', 'Duplicates', 'warn', 'This app is not in your list yet'),
    );
  }

  if (kind === 'invoice') {
    checks.push(
      dayState('Invoice date', v.invoiceDate, true) ??
        row('dates', 'Dates valid', 'ok', 'The invoice date is a real date'),
    );
    const vendor = (v.vendor ?? '').trim().toLowerCase();
    const linked =
      vendor.length >= 3 && CATALOGUE.some((a) => a.vendor.toLowerCase().includes(vendor));
    checks.push(
      linked
        ? row('linked', 'Linked', 'ok', 'Matches a subscription from this vendor')
        : row('linked', 'Linked', 'warn', 'No subscription from this vendor yet'),
    );
    const amount = Number((v.amount ?? '').replace(/,/g, ''));
    checks.push(
      amount > 0
        ? row('price', 'Price check', 'ok', `Amount ${formatINR(amount)}`)
        : row('price', 'Price check', 'warn', 'No amount yet'),
    );
    const no = (v.invoiceNumber ?? '').trim().toUpperCase();
    if (EXISTING_INVOICES.includes(no)) {
      checks.push(row('duplicates', 'Duplicates', 'warn', `Invoice ${no} is already saved`));
      duplicate = {
        id: `inv_${no}`,
        name: no,
        summary: `Invoice ${no} is already saved (₹12,000, paid 15 Oct 2026).`,
      };
    } else checks.push(row('duplicates', 'Duplicates', 'ok', 'No invoice with this number'));
  }

  if (kind === 'contract') {
    const bad = [
      dayState('Contract start', v.startDate, true),
      dayState('Contract end', v.endDate, true),
    ].find((c) => c?.state === 'error');
    const s = readDayInput(v.startDate ?? '');
    const e = readDayInput(v.endDate ?? '');
    const order =
      'iso' in s && 'iso' in e && e.iso <= s.iso
        ? row('dates', 'Dates valid', 'error', 'The end date is not after the start date')
        : null;
    checks.push(
      bad ??
        order ??
        row(
          'dates',
          'Dates valid',
          'iso' in s && 'iso' in e ? 'ok' : 'warn',
          'iso' in s && 'iso' in e
            ? `${formatDate(s.iso)} to ${formatDate(e.iso)}`
            : 'Dates are not filled in yet',
        ),
    );
    const vendor = (v.vendor ?? '').trim().toLowerCase();
    checks.push(
      vendor.length >= 3 && CATALOGUE.some((a) => a.vendor.toLowerCase().includes(vendor))
        ? row('linked', 'Linked', 'ok', 'Matches a vendor you already have')
        : row('linked', 'Linked', 'warn', 'New vendor. It will be added.'),
    );
    const days = Number(v.noticeDays ?? '');
    checks.push(
      v.noticeDays && days > 0
        ? row('notice', 'Notice period', 'ok', `${days} days before the end`)
        : row(
            'notice',
            'Notice period',
            'warn',
            'No notice period. Renewal reminders will use 30 days.',
          ),
    );
    const no = (v.contractNumber ?? '').trim().toUpperCase();
    if (EXISTING_CONTRACTS.includes(no)) {
      checks.push(row('duplicates', 'Duplicates', 'warn', `${no} is already saved`));
      duplicate = {
        id: `con_${no}`,
        name: no,
        summary: `${no} is already saved (Zoom, ends 31 Mar 2027).`,
      };
    } else checks.push(row('duplicates', 'Duplicates', 'ok', 'No contract with this number'));
  }

  return { checks, duplicate, facts };
}

export const manualHandlers = [
  http.get('/api/subscriptions/missing-prices', async ({ request }) => {
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    await wait(200);
    return HttpResponse.json({ items: pricesFor(companyId) });
  }),

  http.patch('/api/subscriptions/prices', async ({ request }) => {
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    if (!allowedKinds(emailOf(request)).includes('subscription'))
      return errorJson(403, 'FORBIDDEN', 'You cannot add prices');
    const items = (await request.json()) as {
      id: string;
      pricePerSeat: number;
      billingCycle: 'monthly' | 'yearly';
    }[];
    if (!Array.isArray(items) || items.length === 0)
      return errorJson(400, 'VALIDATION_ERROR', 'Enter at least one price');
    if (items.some((i) => !(i.pricePerSeat > 0)))
      return errorJson(400, 'VALIDATION_ERROR', 'Prices must be more than 0');
    await wait(300);
    const list = pricesFor(companyId);
    const ids = new Set(items.map((i) => i.id));
    prices.set(
      companyId,
      list.filter((p) => !ids.has(p.id)),
    );
    return HttpResponse.json({ saved: items.length });
  }),

  http.get('/api/catalogue/apps', async ({ request }) => {
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    const q = (new URL(request.url).searchParams.get('q') ?? '').trim().toLowerCase();
    await wait(120);
    return HttpResponse.json({
      items: CATALOGUE.filter((a) => q && a.name.toLowerCase().includes(q)).slice(0, 6),
    });
  }),

  http.get('/api/people/lookup', async ({ request }) => {
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    const email = (new URL(request.url).searchParams.get('email') ?? '').trim().toLowerCase();
    await wait(120);
    const p = PEOPLE.find((x) => x.email === email);
    return p ? HttpResponse.json(p) : errorJson(404, 'NOT_FOUND', 'No one has this email');
  }),

  http.post('/api/manual/:kind/check', async ({ request, params }) => {
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    const kind = String(params.kind) as ManualKind;
    if (!allowedKinds(emailOf(request)).includes(kind))
      return errorJson(403, 'FORBIDDEN', 'You cannot add this kind of record');
    const { fields: values } = (await request.json()) as { fields: ManualValues };
    await wait(250);
    return HttpResponse.json(checkFor(kind, values, companyId));
  }),

  http.post('/api/manual/:kind', async ({ request, params }) => {
    const companyId = companyOf(request);
    if (companyId instanceof Response) return companyId;
    const kind = String(params.kind) as ManualKind;
    if (!allowedKinds(emailOf(request)).includes(kind))
      return errorJson(403, 'FORBIDDEN', 'You cannot add this kind of record');
    const type = request.headers.get('content-type') ?? '';
    const body = type.includes('multipart')
      ? JSON.parse(String((await request.formData()).get('data') ?? '{}'))
      : await request.json();
    const { fields: values, duplicateAction: duplicate } = body as {
      fields: ManualValues;
      duplicateAction?: string;
    };
    const result = checkFor(kind, values, companyId);
    if (result.checks.some((c) => c.state === 'error'))
      return errorJson(422, 'CHECK_FAILED', 'Fix the checks marked × first');
    if (result.duplicate && !duplicate)
      return errorJson(
        422,
        'DUPLICATE_UNANSWERED',
        'Say whether this is the same record or a separate one',
      );
    await wait(400);
    saved.set(companyId, [...(saved.get(companyId) ?? []), values]);
    const name =
      values.name ||
      values.fullName ||
      values.userEmail ||
      values.invoiceNumber ||
      values.contractNumber ||
      'Entry';
    return HttpResponse.json(
      { id: `man_${(saved.get(companyId) ?? []).length}`, name },
      { status: 201 },
    );
  }),
];
