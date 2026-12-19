import { parseCsv } from '../lib/csv';
import { unprocessable, validation } from '../lib/errors';
import { formatInr } from '../lib/money';
import type { TenantDb } from '../lib/tenant';
import { App, Vendor } from '../models';
import { linkSubscriptions } from './applications/link';

const MAX_ROWS = 5000;
/** Spreadsheets uploaded from the Integrations screen may be larger. */
export const MAX_FILE_ROWS = 20_000;

export const TEMPLATE_CSV =
  'app,vendor,category,annual_cost,seats_purchased,seats_used,renewal_date\n' +
  'Slack,Slack Technologies,Collaboration,1200000,500,410,2027-03-31\n' +
  'Figma,Figma Inc,Design,480000,60,38,2027-01-15\n';

const FIELDS = ['app', 'vendor', 'category', 'annualCost', 'seatsPurchased', 'seatsUsed', 'renewalDate'] as const;
type Field = (typeof FIELDS)[number];
const ALIASES: Record<Field, string[]> = {
  app: ['app', 'application', 'app name', 'application name', 'name', 'software'],
  vendor: ['vendor', 'vendor name', 'supplier', 'publisher'],
  category: ['category', 'type'],
  annualCost: ['annual cost', 'yearly cost', 'annual spend', 'cost', 'spend', 'price inr', 'price', 'amount inr', 'amount'],
  seatsPurchased: ['seats purchased', 'seats', 'seats requested', 'licences', 'licenses', 'licences purchased'],
  seatsUsed: ['seats used', 'active seats', 'licences used', 'licenses used'],
  renewalDate: ['renewal date', 'renewal', 'renews on', 'contract end', 'contract end date'],
};
const norm = (h: string) => h.trim().toLowerCase().replace(/[_\s]+/g, ' ');

export interface RowIssue {
  row: number;
  field: Field | null;
  message: string;
}
/** One spreadsheet row as the setup wizard shows it. */
export interface ListedRow {
  row: number;
  app: string;
  seats: number | null;
  renewsOn: string | null;
  renewsText: string;
  problem: string | null;
}
export interface ParsedRow {
  row: number;
  app: string;
  vendor: string | null;
  category: string | null;
  annualCost: number;
  seatsPurchased: number;
  seatsUsed: number;
  renewalDate: string | null;
}

/** Match columns and check every row. Pure: nothing is written. Row numbers are spreadsheet rows (header = 1). */
const analyse = (db: TenantDb, csv: string) => analyseTable(db, parseCsv(csv), MAX_ROWS);

export async function analyseTable(db: TenantDb, table: string[][], maxRows: number) {
  if (table.length < 2) throw validation({ csv: 'The file needs a header row and at least one data row' });
  if (table.length - 1 > maxRows) throw validation({ csv: `Too many rows (max ${maxRows.toLocaleString('en-US')})` });

  const header = table[0];
  const index: Partial<Record<Field, number>> = {};
  const columns = header.map((h, i) => {
    const hit = FIELDS.find((f) => index[f] === undefined && ALIASES[f].includes(norm(h)));
    if (hit) index[hit] = i;
    return { header: h.trim(), matchedTo: hit ?? null };
  });
  if (index.app === undefined) {
    throw validation({ csv: 'Could not find an "app" column. Download the template to see the expected columns.' });
  }

  const errors: RowIssue[] = [];
  const warnings: RowIssue[] = [];
  const rows: ParsedRow[] = [];
  const listing: ListedRow[] = [];
  const seen = new Map<string, number>();
  const cell = (r: string[], f: Field) => {
    const i = index[f];
    return i === undefined ? '' : (r[i] ?? '').trim();
  };
  const num = (raw: string, row: number, field: Field, int: boolean) => {
    if (raw === '') return 0;
    const n = Number(raw.replace(/[₹,\s]/g, ''));
    if (!Number.isFinite(n) || n < 0 || (int && !Number.isInteger(n))) {
      errors.push({ row, field, message: `${int ? 'Enter a whole number' : 'Enter an amount'} of 0 or more` });
      return 0;
    }
    return n;
  };

  table.slice(1).forEach((r, i) => {
    const row = i + 2;
    const before = errors.length;
    const app = cell(r, 'app');
    if (!app) errors.push({ row, field: 'app', message: 'App name is missing' });
    else if (app.length > 200) errors.push({ row, field: 'app', message: 'App name is too long' });
    const key = app.toLowerCase();
    if (app && seen.has(key)) errors.push({ row, field: 'app', message: `Duplicate of row ${seen.get(key)}` });
    else if (app) seen.set(key, row);

    const annualCost = num(cell(r, 'annualCost'), row, 'annualCost', false);
    const seatsPurchased = num(cell(r, 'seatsPurchased'), row, 'seatsPurchased', true);
    const usedRaw = num(cell(r, 'seatsUsed'), row, 'seatsUsed', true);
    const seatsUsed = index.seatsUsed === undefined ? seatsPurchased : usedRaw;
    if (seatsUsed > seatsPurchased) {
      errors.push({ row, field: 'seatsUsed', message: 'Seats used is more than seats purchased' });
    }
    const renewsText = cell(r, 'renewalDate');
    let renewalDate: string | null = renewsText || null;
    if (renewalDate && (!/^\d{4}-\d{2}-\d{2}$/.test(renewalDate) || Number.isNaN(Date.parse(renewalDate)))) {
      errors.push({ row, field: 'renewalDate', message: 'Use the date format 2027-03-31' });
      renewalDate = null;
    }
    if (!cell(r, 'vendor') && app) {
      warnings.push({ row, field: 'vendor', message: 'No vendor given; the app is added without one' });
    }
    listing.push({
      row: row - 1, // the wizard counts data rows: the first row under the header is 1
      app,
      seats: errors.some((e, k) => k >= before && e.field === 'seatsPurchased') ? null : seatsPurchased,
      renewsOn: renewalDate,
      renewsText,
      problem: errors.length > before ? errors[before].message : null,
    });
    if (errors.length === before && app) {
      rows.push({
        row, app, vendor: cell(r, 'vendor') || null, category: cell(r, 'category') || null,
        annualCost, seatsPurchased, seatsUsed, renewalDate,
      });
    }
  });

  const existingApps = await App.find(db.scope({ name: { $in: rows.map((r) => r.app) } })).select('name');
  const existing = new Set(existingApps.map((a) => a.name.toLowerCase()));
  rows.forEach(
    (r) => existing.has(r.app.toLowerCase()) &&
      warnings.push({ row: r.row, field: 'app', message: 'Already in your company; it will be updated' }),
  );

  return {
    columns,
    unmatchedColumns: columns.filter((c) => !c.matchedTo).map((c) => c.header),
    totalRows: table.length - 1,
    validRows: rows.length,
    errors,
    warnings,
    rows,
    listing,
  };
}

/** Preview: which columns matched and what is wrong, without writing anything. */
export async function preview(db: TenantDb, csv: string) {
  const { rows, listing: _listing, ...result } = await analyse(db, csv);
  return {
    ...result,
    sample: rows.slice(0, 5).map((r) => ({ ...r, annualCostFormatted: formatInr(r.annualCost) })),
  };
}

/** Add or update apps (and their vendors) from the file. */
export async function applyImport(db: TenantDb, csv: string, skipInvalid: boolean, excludeRows: number[] = []) {
  const a = await analyse(db, csv);
  if (excludeRows.length) {
    const skip = new Set(excludeRows.map((n) => n + 1)); // wizard row -> spreadsheet row
    a.rows = a.rows.filter((r) => !skip.has(r.row));
  }
  if (a.errors.length && !skipInvalid) {
    throw unprocessable(`${a.errors.length} problem(s) found in the file; fix them or skip the invalid rows`, 'IMPORT_HAS_ERRORS');
  }
  if (a.rows.length === 0) throw unprocessable('There are no valid rows to import', 'IMPORT_EMPTY');
  const saved = await saveRows(db, a.rows);
  return { ...saved, rowsSkipped: a.totalRows - a.rows.length, issues: a.errors };
}

/** Saves checked subscription rows: vendors first, then each app is added or updated. */
export async function saveRows(db: TenantDb, rows: ParsedRow[]) {
  const a = { rows };
  const vendorNames = [...new Set(a.rows.map((r) => r.vendor).filter((v): v is string => !!v))];
  const existingVendors = vendorNames.length ? await db.find(Vendor, { name: { $in: vendorNames } }) : [];
  const vendors = new Map(existingVendors.map((v) => [v.name.toLowerCase(), v]));
  let vendorsCreated = 0;
  for (const name of vendorNames) {
    if (vendors.has(name.toLowerCase())) continue;
    const spend = a.rows.filter((r) => r.vendor === name).reduce((s, r) => s + r.annualCost, 0);
    vendors.set(name.toLowerCase(), await db.create(Vendor, { name, annualSpend: spend }));
    vendorsCreated++;
  }

  const appNames = a.rows.map((r) => r.app);
  const existingApps = appNames.length ? await db.find(App, { name: { $in: appNames } }) : [];
  const existing = new Map(existingApps.map((x) => [x.name.toLowerCase(), x]));
  let created = 0;
  let updated = 0;
  const fresh: Record<string, unknown>[] = [];
  for (const r of a.rows) {
    const values = {
      vendorId: r.vendor ? vendors.get(r.vendor.toLowerCase())!.id : null,
      category: r.category,
      annualCost: r.annualCost,
      seatsPurchased: r.seatsPurchased,
      seatsUsed: r.seatsUsed,
      renewalDate: r.renewalDate,
    };
    const found = existing.get(r.app.toLowerCase());
    if (found) {
      await db.updateOne(App, { _id: found.id }, { $set: values });
      updated++;
    } else {
      fresh.push({ ...values, name: r.app });
      created++;
    }
  }
  if (fresh.length) await db.insertMany(App, fresh);
  await linkSubscriptions(db); // each new subscription shows on the Applications screen
  return { appsCreated: created, appsUpdated: updated, vendorsCreated };
}
