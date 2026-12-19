import { notFound, unprocessable, validation } from '../lib/errors';
import { readTable } from '../lib/spreadsheet';
import type { TenantDb } from '../lib/tenant';
import { App, Department, Employee, ImportBatch, Merchant, SpendRecord, UsageEvent } from '../models';
import { IMPORT_KINDS, type ImportKind } from '../models/ImportBatch';
import { analyseTable, MAX_FILE_ROWS, saveRows, type ParsedRow } from './imports.service';
import { markFileUsed } from './integrations.service';

/** What the Integrations screen and the setup wizard call the kinds of file. */
const KIND_ALIASES: Record<string, ImportKind> = {
  subscriptions: 'subscriptions', procurement: 'subscriptions',
  licences: 'licences', usage: 'licences',
  people: 'people', employees: 'people',
  invoices: 'invoices',
};
export const resolveKind = (raw: string): ImportKind | null => KIND_ALIASES[raw] ?? null;
export const KIND_NAMES = Object.keys(KIND_ALIASES) as [string, ...string[]];

/** A checked file is kept this long before "Import" stops working. */
export const BATCH_TTL_MS = 30 * 60 * 1000;
const ISSUES_SHOWN = 100;

export interface RowIssue {
  row: number;
  field: string | null;
  message: string;
}

// ---------------------------------------------------------------- reading columns

type Spec = { fields: Record<string, string[]>; required: string[] };
const norm = (h: string) => h.trim().toLowerCase().replace(/[_\s]+/g, ' ');

const SPECS: Record<Exclude<ImportKind, 'subscriptions'>, Spec> = {
  people: {
    fields: {
      email: ['email', 'email address', 'work email'],
      name: ['name', 'full name', 'employee', 'employee name'],
      team: ['team', 'department', 'dept'],
      status: ['status'],
      leftOn: ['left on', 'left date', 'last working day', 'date of leaving'],
    },
    required: ['email', 'name'],
  },
  licences: {
    fields: {
      email: ['email', 'email address', 'user', 'user email', 'work email'],
      name: ['name', 'full name', 'employee', 'employee name'],
      app: ['app', 'application', 'app name', 'software'],
      lastUsedOn: ['last used on', 'last used', 'last active', 'last login', 'last seen'],
    },
    required: ['email', 'app', 'lastUsedOn'],
  },
  invoices: {
    fields: {
      invoiceNumber: ['invoice number', 'invoice no', 'invoice', 'bill number'],
      app: ['app', 'application', 'app name', 'software', 'vendor'],
      paidOn: ['paid on', 'paid date', 'payment date', 'date'],
      amountInr: ['amount inr', 'amount', 'paid', 'total inr', 'total'],
    },
    required: ['app', 'paidOn', 'amountInr'],
  },
};

const COMPANY_HEADERS = ['company', 'company name', 'organisation', 'organization'];

function matchColumns(header: string[], spec: Spec) {
  const index: Record<string, number> = {};
  const columns = header.map((h, i) => {
    const hit = Object.keys(spec.fields).find((f) => index[f] === undefined && spec.fields[f].includes(norm(h)));
    if (hit) index[hit] = i;
    return { header: h.trim(), matchedTo: hit ?? (COMPANY_HEADERS.includes(norm(h)) ? 'company' : null) };
  });
  return { index, columns };
}

// ---------------------------------------------------------------- reading values

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

/** 2027-03-31, 31-03-2027 or 31/03/2027 → "2027-03-31". */
function readDay(raw: string): string | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  let hit = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (hit) [y, m, d] = [+hit[1], +hit[2], +hit[3]];
  else if ((hit = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s))) [d, m, y] = [+hit[1], +hit[2], +hit[3]];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

const readAmount = (raw: string): number | null => {
  if (raw.trim() === '') return null;
  const n = Number(raw.replace(/[₹,\s]/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** Someone's email, or how they are written in a file: dots and "+tags" before the @ do not tell people apart. */
export const canonical = (email: string) => {
  const [local = '', domain = ''] = email.toLowerCase().split('@');
  return `${(local.split('+')[0] ?? '').replace(/\./g, '')}@${domain}`;
};
export const nameKey = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- the check

export interface Preview {
  importId: string;
  kind: ImportKind;
  fileName: string;
  rowsRead: number;
  goodRows: number;
  columnsMatched: number;
  columnsTotal: number;
  emailsToMatch: number;
  duplicates: number;
  blocked: { code: 'WRONG_COMPANY'; message: string } | null;
  issues: RowIssue[];
  issuesTotal: number;
  columns: { header: string; matchedTo: string | null }[];
  /** The setup wizard's names for the same numbers, and its per-row list (subscriptions only). */
  rowCount: number;
  readyCount: number;
  rows?: unknown[];
}

/** Tenant check: a "company" column must name this company. Returns the first other name, if any. */
async function otherCompany(db: TenantDb, table: string[][], columns: { matchedTo: string | null }[]): Promise<string | null> {
  const at = columns.findIndex((c) => c.matchedTo === 'company');
  if (at < 0) return null;
  const merchant = await Merchant.findById(db.merchantId).select('name slug');
  const mine = new Set([merchant?.name, merchant?.slug].filter((x): x is string => !!x).map(nameKey));
  for (const r of table.slice(1)) {
    const v = (r[at] ?? '').trim();
    if (v && !mine.has(nameKey(v))) return v;
  }
  return null;
}

interface Checked {
  rows: Record<string, unknown>[];
  issues: RowIssue[];
  rowsRead: number;
  unmatched: number;
  duplicates: number;
  columns: { header: string; matchedTo: string | null }[];
  extra?: { rows?: unknown[] };
}

async function checkSubscriptions(db: TenantDb, table: string[][]): Promise<Checked> {
  const a = await analyseTable(db, table, MAX_FILE_ROWS);
  const issues: RowIssue[] = a.errors.map((e) => ({ row: e.row, field: e.field, message: e.message }));
  return {
    rows: a.rows as unknown as Record<string, unknown>[],
    issues,
    rowsRead: a.totalRows,
    unmatched: 0,
    duplicates: issues.filter((i) => i.message.startsWith('Duplicate of row')).length,
    columns: a.columns,
    extra: { rows: a.listing },
  };
}

async function checkSpec(db: TenantDb, kind: Exclude<ImportKind, 'subscriptions'>, table: string[][]): Promise<Checked> {
  const spec = SPECS[kind];
  const { index, columns } = matchColumns(table[0] ?? [], spec);
  const missing = spec.required.filter((f) => index[f] === undefined);
  if (missing.length) {
    throw validation({
      file: `We could not find ${missing.map((f) => `a "${spec.fields[f][0]}"`).join(' or ')} column. Download the template to see the columns we expect.`,
    });
  }
  const body = table.slice(1);
  const cell = (r: string[], f: string) => (index[f] === undefined ? '' : (r[index[f]] ?? '').trim());
  const issues: RowIssue[] = [];
  const rows: Record<string, unknown>[] = [];
  const seen = new Map<string, number>();
  let unmatched = 0;
  let duplicates = 0;

  const appDocs = await App.find(db.scope({})).select('name vendorId');
  const apps = new Map(appDocs.map((a) => [a.name.toLowerCase(), a]));
  let people: ReturnType<typeof peopleIndex> | null = null;
  if (kind === 'licences') people = peopleIndex(await Employee.find(db.scope({})).select('name email'));
  const today = new Date().toISOString().slice(0, 10);

  body.forEach((r, i) => {
    const row = i + 2; // spreadsheet row, header = 1
    const before = issues.length;
    const bad = (field: string | null, message: string) => issues.push({ row, field, message });
    const dup = (key: string) => {
      if (seen.has(key)) {
        bad(null, `Duplicate of row ${seen.get(key)}`);
        duplicates++;
        return true;
      }
      seen.set(key, row);
      return false;
    };

    if (kind === 'people') {
      const email = cell(r, 'email').toLowerCase();
      const name = cell(r, 'name');
      if (!email) bad('email', 'Email is missing');
      else if (!isEmail(email)) bad('email', 'This is not a valid email');
      if (!name) bad('name', 'Name is missing');
      const statusRaw = cell(r, 'status').toLowerCase();
      const left = ['inactive', 'left', 'former', 'resigned', 'terminated', 'exited'].includes(statusRaw);
      if (statusRaw && !left && !['active', 'current', 'working'].includes(statusRaw)) bad('status', 'Use Active or Left');
      const leftRaw = cell(r, 'leftOn');
      const leftOn = leftRaw ? readDay(leftRaw) : null;
      if (leftRaw && !leftOn) bad('leftOn', 'Use the date format 2027-03-31');
      if (email && isEmail(email) && dup(email)) return;
      if (issues.length === before) rows.push({ email, name, team: cell(r, 'team') || null, status: left || leftOn ? 'INACTIVE' : 'ACTIVE', leftOn: left || leftOn ? leftOn : null });
      return;
    }

    if (kind === 'licences') {
      const email = cell(r, 'email');
      const appName = cell(r, 'app');
      if (!email) bad('email', 'Email is missing');
      else if (!isEmail(email)) bad('email', 'This is not a valid email');
      if (!appName) bad('app', 'App name is missing');
      const usedRaw = cell(r, 'lastUsedOn');
      const usedOn = usedRaw ? readDay(usedRaw) : null;
      if (!usedRaw) bad('lastUsedOn', 'Last used date is missing');
      else if (!usedOn) bad('lastUsedOn', 'Use the date format 2027-03-31');
      else if (usedOn > today) bad('lastUsedOn', 'This date is in the future');
      const app = appName ? apps.get(appName.toLowerCase()) : undefined;
      if (appName && !app) bad('app', `"${appName}" is not one of your apps yet. Import your subscriptions first.`);
      let person: { id: string } | null = null;
      if (email && isEmail(email)) {
        person = people!.find(email, cell(r, 'name'));
        if (!person) {
          unmatched++;
          bad('email', 'No person matches this email');
        }
      }
      if (email && appName && dup(`${email.toLowerCase()}|${appName.toLowerCase()}`)) return;
      if (issues.length === before && person && app) rows.push({ employeeId: person.id, appId: app.id, usedOn });
      return;
    }

    // invoices
    const appName = cell(r, 'app');
    const paidRaw = cell(r, 'paidOn');
    const paidOn = paidRaw ? readDay(paidRaw) : null;
    const amount = readAmount(cell(r, 'amountInr'));
    const app = appName ? apps.get(appName.toLowerCase()) : undefined;
    if (!appName) bad('app', 'App name is missing');
    else if (!app) bad('app', `"${appName}" is not one of your apps yet. Import your subscriptions first.`);
    if (!paidRaw) bad('paidOn', 'Paid date is missing');
    else if (!paidOn) bad('paidOn', 'Use the date format 2027-03-31');
    if (amount === null) bad('amountInr', 'Enter an amount of 0 or more');
    const invoice = cell(r, 'invoiceNumber');
    if (invoice && dup(invoice.toLowerCase())) return;
    if (issues.length === before && app && paidOn && amount !== null) {
      rows.push({ invoiceNumber: invoice || null, appId: app.id, vendorId: app.vendorId ?? null, amount, periodStart: `${paidOn.slice(0, 7)}-01` });
    }
  });

  return { rows, issues, rowsRead: body.length, unmatched, duplicates, columns };
}

/** People can be found by email, then by how the email is written (dots, +tags), then by name. */
export function peopleIndex(list: Employee[]) {
  const byEmail = new Map(list.map((e) => [e.email.toLowerCase(), e]));
  const group = (key: (e: Employee) => string) => {
    const m = new Map<string, Employee[]>();
    for (const e of list) m.set(key(e), [...(m.get(key(e)) ?? []), e]);
    return m;
  };
  const byAlias = group((e) => canonical(e.email));
  const byName = group((e) => nameKey(e.name));
  const only = (m: Map<string, Employee[]>, k: string) => (m.get(k)?.length === 1 ? m.get(k)![0] : null);
  return {
    find(email: string, name: string): Employee | null {
      return byEmail.get(email.toLowerCase()) ?? only(byAlias, canonical(email)) ?? (name ? only(byName, nameKey(name)) : null);
    },
  };
}

/** Reads, checks and remembers one file. Nothing but the batch is written. */
export async function previewFile(db: TenantDb, userId: string, kindRaw: string, file: { buffer: Buffer; originalname: string }, sourceKey?: string): Promise<Preview> {
  const kind = resolveKind(kindRaw);
  if (!kind) throw validation({ kind: 'Choose subscriptions, licences, people or invoices' });
  const table = readTable(file.buffer, file.originalname);
  if (table.length < 2) throw validation({ file: 'The file needs a header row and at least one data row' });
  if (table.length - 1 > MAX_FILE_ROWS) throw validation({ file: `Too many rows (max ${MAX_FILE_ROWS.toLocaleString('en-US')}). Split the file and upload the parts.` });

  const head = matchColumns(table[0] ?? [], SPECS.people); // only to find a company column before the kind's own matching
  const other = await otherCompany(db, table, head.columns);
  const base = { kind, fileName: file.originalname, sourceKey: sourceKey ?? null, createdBy: userId };

  let blocked: Preview['blocked'] = null;
  let checked: Checked;
  if (other) {
    blocked = { code: 'WRONG_COMPANY', message: `This file is for "${other}", not for your company, so nothing was imported.` };
    checked = { rows: [], issues: [], rowsRead: table.length - 1, unmatched: 0, duplicates: 0, columns: head.columns };
  } else {
    checked = kind === 'subscriptions' ? await checkSubscriptions(db, table) : await checkSpec(db, kind, table);
  }

  const batch = await db.create(ImportBatch, {
    ...base,
    status: blocked ? 'BLOCKED' : 'PREVIEW',
    rowsRead: checked.rowsRead,
    goodRows: checked.rows.length,
    unmatchedEmails: checked.unmatched,
    duplicateRows: checked.duplicates,
    summary: { columns: checked.columns, issuesTotal: checked.issues.length, blocked },
    rows: checked.rows,
  });

  const matched = checked.columns.filter((c) => c.matchedTo && c.matchedTo !== 'company').length;
  return {
    importId: batch.id,
    kind,
    fileName: batch.fileName,
    rowsRead: checked.rowsRead,
    goodRows: checked.rows.length,
    columnsMatched: matched,
    columnsTotal: checked.columns.length,
    emailsToMatch: checked.unmatched,
    duplicates: checked.duplicates,
    blocked,
    issues: checked.issues.slice(0, ISSUES_SHOWN),
    issuesTotal: checked.issues.length,
    columns: checked.columns,
    rowCount: checked.rowsRead,
    readyCount: checked.rows.length,
    ...(checked.extra?.rows ? { rows: checked.extra.rows } : {}),
  };
}

// ---------------------------------------------------------------- saving

const chunks = <T>(list: T[], n = 1000): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

export interface Committed {
  batch: ImportBatch;
  kind: ImportKind;
  saved: number;
}

/** Saves the good rows of a checked file, once. `skipRows` are data-row numbers (the first row under the header is 1). */
export async function commitBatch(db: TenantDb, id: string, skipRows: number[] = []): Promise<Committed> {
  const batch = await db.findById(ImportBatch, id);
  if (!batch || batch.status === 'BLOCKED' || Date.now() - batch.createdAt.getTime() > BATCH_TTL_MS) {
    if (batch?.status === 'BLOCKED') throw unprocessable('This file was for another company and cannot be imported.', 'WRONG_COMPANY');
    throw notFound('This upload has expired. Upload the file again.');
  }
  if (batch.status === 'COMMITTED') throw unprocessable('This file was already imported.', 'ALREADY_IMPORTED');

  // Claim it first, so two presses of the button cannot save the rows twice
  const claimed = await db.findOneAndUpdate(
    ImportBatch,
    { _id: id, status: 'PREVIEW' },
    { $set: { status: 'COMMITTED', committedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!claimed) throw unprocessable('This file was already imported.', 'ALREADY_IMPORTED');

  const skip = new Set(skipRows);
  let saved = 0;
  switch (claimed.kind) {
    case 'subscriptions': {
      const rows = (claimed.rows as unknown as ParsedRow[]).filter((r) => !skip.has(r.row - 1));
      if (rows.length === 0) throw unprocessable('There are no good rows to import', 'IMPORT_EMPTY');
      const out = await saveRows(db, rows);
      saved = out.appsCreated + out.appsUpdated;
      break;
    }
    case 'people':
      saved = await savePeople(db, claimed.rows as unknown as PersonRow[]);
      break;
    case 'licences':
      saved = await saveUsage(db, claimed.rows as unknown as UsageRow[]);
      break;
    case 'invoices':
      saved = await saveInvoices(db, claimed.rows as unknown as InvoiceRow[]);
      break;
  }
  await db.updateOne(ImportBatch, { _id: id }, { $set: { goodRows: saved } });
  claimed.goodRows = saved;
  await markFileUsed(db, claimed.sourceKey);
  return { batch: claimed, kind: claimed.kind, saved };
}

interface PersonRow { email: string; name: string; team: string | null; status: 'ACTIVE' | 'INACTIVE'; leftOn: string | null }
async function savePeople(db: TenantDb, rows: PersonRow[]): Promise<number> {
  if (rows.length === 0) throw unprocessable('There are no good rows to import', 'IMPORT_EMPTY');
  const departments = new Map((await db.find(Department, {})).map((d) => [d.name.toLowerCase(), d]));
  for (const name of new Set(rows.map((r) => r.team).filter((t): t is string => !!t))) {
    if (!departments.has(name.toLowerCase())) departments.set(name.toLowerCase(), await db.create(Department, { name }));
  }
  const existing = new Map((await db.find(Employee, {})).map((e) => [e.email.toLowerCase(), e]));
  const fresh: Record<string, unknown>[] = [];
  for (const r of rows) {
    const values = {
      name: r.name,
      departmentId: r.team ? departments.get(r.team.toLowerCase())!.id : null,
      status: r.status,
      leftAt: r.status === 'INACTIVE' ? r.leftOn : null,
      leftOn: r.status === 'INACTIVE' ? r.leftOn : null,
    };
    const found = existing.get(r.email);
    if (found) await db.updateOne(Employee, { _id: found.id }, { $set: values });
    else fresh.push({ ...values, email: r.email });
  }
  for (const part of chunks(fresh)) await db.insertMany(Employee, part);
  return rows.length;
}

interface UsageRow { employeeId: string; appId: string; usedOn: string }
async function saveUsage(db: TenantDb, rows: UsageRow[]): Promise<number> {
  if (rows.length === 0) throw unprocessable('There are no good rows to import', 'IMPORT_EMPTY');
  const apps = [...new Set(rows.map((r) => r.appId))];
  const have = await UsageEvent.find(db.scope({ appId: { $in: apps } })).select('employeeId appId usedAt day');
  const seen = new Set(have.map((e) => `${e.employeeId}|${e.appId}|${e.day ?? e.usedAt.toISOString().slice(0, 10)}`));
  const fresh = rows.filter((r) => !seen.has(`${r.employeeId}|${r.appId}|${r.usedOn}`));
  for (const part of chunks(fresh)) {
    try {
      await db.insertMany(
        UsageEvent,
        part.map((r) => ({ employeeId: r.employeeId, appId: r.appId, day: r.usedOn, usedAt: new Date(`${r.usedOn}T12:00:00Z`) })),
        false, // one row per person, app and day
      );
    } catch (err: unknown) {
      const e = err as { code?: number; writeErrors?: Array<{ code?: number }> };
      if (e?.code !== 11000 && !e?.writeErrors?.every((w) => w.code === 11000)) throw err;
    }
  }
  return rows.length;
}

interface InvoiceRow { invoiceNumber: string | null; appId: string; vendorId: string | null; amount: number; periodStart: string }
async function saveInvoices(db: TenantDb, rows: InvoiceRow[]): Promise<number> {
  if (rows.length === 0) throw unprocessable('There are no good rows to import', 'IMPORT_EMPTY');
  for (const part of chunks(rows)) {
    await db.insertMany(
      SpendRecord,
      part.map((r) => ({ appId: r.appId, vendorId: r.vendorId, amount: r.amount, periodStart: r.periodStart })),
    );
  }
  return rows.length;
}

export { IMPORT_KINDS };
