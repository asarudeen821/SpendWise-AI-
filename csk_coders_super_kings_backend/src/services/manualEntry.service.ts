import { longDay, readDayInput, shiftDay } from '../lib/dayInput';
import { forbidden, notFound, unprocessable, validation } from '../lib/errors';
import { formatInr } from '../lib/money';
import { notify } from '../lib/notify';
import type { TenantDb } from '../lib/tenant';
import {
  App, AppSeat, Contract, Department, Employee, Invoice, Membership, Merchant, SpendRecord, Subscription, UsageEvent, User, Vendor,
} from '../models';
import type { Role } from '../models/Membership';
import { normaliseVendorName } from '../models/Vendor';
import { peopleIndex } from './importPipeline.service';
import { createSubscription, syncFromApps, vendorFor, yearly } from './subscriptions.service';

export const MANUAL_KINDS = ['subscription', 'employee', 'usage', 'invoice', 'contract'] as const;
export type ManualKind = (typeof MANUAL_KINDS)[number];

/** Who may add each kind by hand. */
export const KIND_ROLES: Record<ManualKind, readonly Role[]> = {
  subscription: ['OWNER', 'ADMIN', 'PROCUREMENT'],
  employee: ['OWNER', 'ADMIN'],
  usage: ['OWNER', 'ADMIN'],
  invoice: ['OWNER', 'ADMIN', 'FINANCE'],
  contract: ['OWNER', 'ADMIN', 'PROCUREMENT'],
};

const FIELD_KEYS: Record<ManualKind, readonly string[]> = {
  subscription: ['name', 'vendor', 'plan', 'category', 'seats', 'price', 'cycle', 'currency', 'startDate', 'renewalDate', 'autoRenews', 'noticeDays', 'ownerEmail', 'department', 'boughtThrough', 'poNumber', 'company'],
  employee: ['fullName', 'workEmail', 'employeeId', 'department', 'status', 'leavingDate', 'managerEmail', 'type', 'company'],
  usage: ['app', 'userEmail', 'lastActive', 'daysActive', 'licenceType', 'company'],
  invoice: ['invoiceNumber', 'vendor', 'app', 'invoiceDate', 'billingPeriod', 'amount', 'seatsBilled', 'company'],
  contract: ['contractNumber', 'vendor', 'startDate', 'endDate', 'totalValue', 'seats', 'autoRenews', 'noticeDays', 'company'],
};

export type CheckState = 'OK' | 'WARN' | 'ERROR';
export interface Check {
  key: string;
  name: string;
  state: CheckState;
  note: string;
}
export interface Duplicate {
  id: string;
  name: string;
  summary: string;
}
export type Fields = Record<string, string>;
export type DuplicateAction = 'merge' | 'separate';

interface Ctx {
  db: TenantDb;
  merchant: Merchant;
  /** Saving, not just checking: a missing required field is a problem. */
  strict: boolean;
}

interface Prepared<D> {
  problems: Record<string, string>;
  checks: Check[];
  duplicate: Duplicate | null;
  derived: Record<string, unknown>;
  data: D;
}

const row = (key: string, name: string, state: CheckState, note: string): Check => ({ key, name, state, note });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const SOURCE_WORDS: Record<string, string> = { MANUAL: 'a manual entry', IMPORT: 'a spreadsheet', INTEGRATION: 'a connected system' };
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The values as trimmed text; numbers and booleans from a JSON body are turned into text first. */
export function toFields(kind: ManualKind, raw: Record<string, string | number | boolean | null>): Fields {
  const allowed = new Set(FIELD_KEYS[kind]);
  const unknown = Object.keys(raw).filter((k) => !allowed.has(k));
  if (unknown.length) throw validation(Object.fromEntries(unknown.map((k) => [k, 'This field is not accepted'])));
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v === null ? '' : String(v).trim()]));
}

// ---------------------------------------------------------------- field readers (each records its own problem)

type Problems = Record<string, string>;

function text(p: Problems, f: Fields, key: string, message: string, ctx: Ctx, required: boolean, max = 200): string {
  const v = f[key] ?? '';
  if (v === '') {
    if (required && ctx.strict) p[key] = message;
  } else if (v.length > max) p[key] = `Use ${max} characters or fewer`;
  return v;
}

function day(p: Problems, f: Fields, key: string, message: string, ctx: Ctx, required: boolean): string | null {
  const v = f[key] ?? '';
  if (v === '') {
    if (required && ctx.strict) p[key] = message;
    return null;
  }
  const r = readDayInput(v);
  if ('problem' in r) {
    p[key] = r.problem;
    return null;
  }
  return r.iso;
}

function whole(p: Problems, f: Fields, key: string, message: string, ctx: Ctx, opts: { required?: boolean; min?: number; max?: number } = {}): number | null {
  const v = (f[key] ?? '').replace(/,/g, '');
  if (v === '') {
    if (opts.required && ctx.strict) p[key] = message;
    return null;
  }
  const n = Number(v);
  const min = opts.min ?? 0;
  const max = opts.max ?? 10_000_000;
  if (!Number.isInteger(n) || n < min || n > max) {
    p[key] = `Enter a whole number from ${min} to ${max.toLocaleString('en-IN')}`;
    return null;
  }
  return n;
}

function amount(p: Problems, f: Fields, key: string, message: string, ctx: Ctx, opts: { required?: boolean; positive?: boolean } = {}): number | null {
  const v = (f[key] ?? '').replace(/[₹,\s]/g, '');
  if (v === '') {
    if (opts.required && ctx.strict) p[key] = message;
    return null;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 99_999_999_999 || (opts.positive && n <= 0)) {
    p[key] = opts.positive ? 'Enter an amount more than 0' : 'Enter an amount of 0 or more';
    return null;
  }
  return Math.round(n * 100) / 100;
}

const yesNo = (p: Problems, f: Fields, key: string, fallback: boolean): boolean => {
  const v = (f[key] ?? '').toLowerCase();
  if (v === '') return fallback;
  if (!['yes', 'no', 'true', 'false'].includes(v)) p[key] = 'Choose Yes or No';
  return v === 'yes' || v === 'true';
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function email(p: Problems, f: Fields, key: string, message: string, ctx: Ctx, required: boolean): string {
  const v = (f[key] ?? '').toLowerCase();
  if (v === '') {
    if (required && ctx.strict) p[key] = message;
  } else if (!EMAIL.test(v)) p[key] = 'Write a full email, like name@company.com';
  return v;
}

/** The "Dates valid" row: the first date problem, or what was read. */
function datesCheck(p: Problems, keys: string[], ok: string, missing: string): Check {
  const bad = keys.find((k) => p[k]);
  if (bad) return row('dates', 'Dates valid', 'ERROR', p[bad] ?? 'Check the dates');
  return row('dates', 'Dates valid', ok ? 'OK' : 'WARN', ok || missing);
}

/** Tenant check: a "company" value must name this company. */
function companyCheck(p: Problems, f: Fields, ctx: Ctx): Check {
  const given = (f.company ?? '').trim();
  if (given && ![ctx.merchant.name, ctx.merchant.slug].some((n) => n.toLowerCase() === given.toLowerCase())) {
    p.company = `This is for "${given}", not ${ctx.merchant.name}`;
    return row('company', 'Right company', 'ERROR', p.company);
  }
  return row('company', 'Right company', 'OK', `Will be saved to ${ctx.merchant.name}`);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** "Miro" and "Miro Business" are the same app; "Zoom" and "Zoominfo" are not. */
const sameName = (a: string, b: string) => {
  const x = norm(a);
  const y = norm(b);
  if (x.length < 3 || y.length < 3) return false;
  return x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `);
};

async function memberByEmail(db: TenantDb, address: string) {
  if (!address) return null;
  const user = await User.findOne({ email: address });
  if (!user) return null;
  return (await Membership.findOne({ userId: user.id, merchantId: db.merchantId })) ? user : null;
}

const given = (f: Fields) => new Set(Object.keys(f).filter((k) => f[k] !== ''));

// ---------------------------------------------------------------- subscription

interface SubData {
  name: string; vendor: string; plan: string; category: string; seats: number; price: number; cycle: 'MONTHLY' | 'YEARLY';
  startDate: string | null; renewalDate: string; autoRenews: boolean; noticeDays: number | null; ownerUserId: string | null;
  departmentName: string; boughtThrough: string; poNumber: string; given: Set<string>;
}

async function prepareSubscription(ctx: Ctx, f: Fields): Promise<Prepared<SubData>> {
  const { db } = ctx;
  const p: Problems = {};
  const name = text(p, f, 'name', 'Enter the app name', ctx, true);
  const vendor = text(p, f, 'vendor', 'Enter the vendor', ctx, true);
  const seats = whole(p, f, 'seats', 'Enter how many seats you buy', ctx, { required: true, min: 1, max: 1_000_000 });
  const price = amount(p, f, 'price', 'Enter the price per seat, before GST', ctx, { required: true, positive: true });
  const cycleRaw = (f.cycle ?? '').toLowerCase();
  if (cycleRaw === '' ? ctx.strict : !['monthly', 'yearly'].includes(cycleRaw)) p.cycle = 'Choose monthly or yearly billing';
  const currency = (f.currency || ctx.merchant.currency).toUpperCase();
  const allowed = [...new Set([ctx.merchant.currency, 'INR'])];
  if (!allowed.includes(currency)) p.currency = `Your company is billed in ${allowed.join(' or ')}. Choose that currency.`;
  const startDate = day(p, f, 'startDate', '', ctx, false);
  const renewalDate = day(p, f, 'renewalDate', 'Enter the renewal date', ctx, true);
  if (startDate && renewalDate && renewalDate < startDate) p.renewalDate = 'The renewal date must not be before the start date.';
  const autoRenews = yesNo(p, f, 'autoRenews', true);
  const noticeDays = whole(p, f, 'noticeDays', '', ctx, { max: 365 });
  const ownerEmail = email(p, f, 'ownerEmail', '', ctx, false);
  const plan = text(p, f, 'plan', '', ctx, false, 100);
  const category = text(p, f, 'category', '', ctx, false, 60);
  const boughtThrough = text(p, f, 'boughtThrough', '', ctx, false, 60);
  const poNumber = text(p, f, 'poNumber', '', ctx, false, 80);
  const departmentName = text(p, f, 'department', '', ctx, false, 100);

  const checks: Check[] = [companyCheck(p, f, ctx)];
  checks.push(datesCheck(p, ['renewalDate', 'startDate'], renewalDate ? `Renewal date ${longDay(renewalDate)}` : '', 'Renewal date is not filled in yet'));
  checks.push(
    price && price > 0
      ? row('price', 'Price present', 'OK', `₹${price.toLocaleString('en-IN')} per seat a ${cycleRaw === 'yearly' ? 'year' : 'month'}`)
      : p.price
        ? row('price', 'Price present', 'ERROR', p.price)
        : row('price', 'Price present', 'WARN', 'No price yet. Savings for this app are skipped until you add one.'),
  );
  const owner = ownerEmail && !p.ownerEmail ? await memberByEmail(db, ownerEmail) : null;
  checks.push(
    owner
      ? row('owner', 'Owner matched', 'OK', `${ownerEmail} → ${owner.name}`)
      : row('owner', 'Owner matched', p.ownerEmail ? 'ERROR' : 'WARN', p.ownerEmail ?? (ownerEmail ? 'No one in your company has this email yet' : 'No owner yet')),
  );

  // Likely duplicate: the same app under a similar name
  let duplicate: Duplicate | null = null;
  if (name) {
    await syncFromApps(db); // every app has its subscription row, so an id can be given
    const [subs, apps] = await Promise.all([
      db.find(Subscription, { status: { $ne: 'CANCELLED' } }),
      App.find(db.scope({})).select('name'),
    ]);
    const appNameById = new Map(apps.map((a) => [a.id, a.name]));
    const hit = subs.find((s) => sameName(appNameById.get(s.appId) ?? '', name));
    if (hit) {
      const hitName = appNameById.get(hit.appId) ?? name;
      duplicate = {
        id: hit.id,
        name: hitName,
        summary: `${hitName} is already listed (from ${SOURCE_WORDS[hit.source] ?? 'an earlier entry'}, ${plural(hit.seatsPaid, 'seat', 'seats')}${hit.renewalDate ? `, renews ${longDay(hit.renewalDate)}` : ''}).`,
      };
    }
  }
  checks.push(duplicate ? row('duplicates', 'Duplicates', 'WARN', `Looks like ${duplicate.name}, already listed`) : row('duplicates', 'Duplicates', 'OK', 'Not listed yet'));

  const cycle = cycleRaw === 'yearly' ? 'YEARLY' : 'MONTHLY';
  const yearlyCost = seats && price ? yearly(seats, price, cycle) : null;
  return {
    problems: p, checks, duplicate,
    derived: {
      yearlyCost, yearlyCostFormatted: yearlyCost === null ? null : formatInr(yearlyCost),
      noticeDeadline: renewalDate && noticeDays ? shiftDay(renewalDate, noticeDays) : null,
    },
    data: {
      name, vendor, plan, category, seats: seats ?? 0, price: price ?? 0, cycle, startDate, renewalDate: renewalDate ?? '', autoRenews, noticeDays,
      ownerUserId: owner?.id ?? null, departmentName, boughtThrough, poNumber, given: given(f),
    },
  };
}

async function departmentId(db: TenantDb, name: string): Promise<string | null> {
  if (!name) return null;
  const all = await db.find(Department, {});
  return (all.find((d) => d.name.toLowerCase() === name.toLowerCase()) ?? (await db.create(Department, { name }))).id;
}

type Saved = { id: string; name: string; action: 'created' | 'merged'; before: Record<string, unknown> | null; after: Record<string, unknown> };

async function saveSubscription(ctx: Ctx, who: Who, d: SubData, duplicate: Duplicate | null, action: DuplicateAction | undefined): Promise<Saved> {
  const { db } = ctx;
  const deptId = await departmentId(db, d.departmentName);

  if (duplicate && action === 'merge') {
    const sub = await db.findById(Subscription, duplicate.id);
    if (!sub) throw notFound('Subscription not found');
    const app = await db.findById(App, sub.appId);
    const before = { plan: sub.plan, seatsPaid: sub.seatsPaid, pricePerSeat: sub.pricePerSeat, billingCycle: sub.billingCycle, renewalDate: sub.renewalDate, ownerUserId: sub.ownerUserId, yearlyCost: sub.yearlyCost };
    const has = (k: string) => d.given.has(k);
    // Only the fields that were given change
    const seatsPaid = has('seats') ? d.seats : sub.seatsPaid;
    const pricePerSeat = has('price') ? d.price : sub.pricePerSeat;
    const billingCycle = has('cycle') ? d.cycle : sub.billingCycle;
    const patch = {
      plan: has('plan') ? d.plan : sub.plan,
      seatsPaid, pricePerSeat, billingCycle,
      yearlyCost: yearly(seatsPaid, pricePerSeat, billingCycle),
      renewalDate: has('renewalDate') ? d.renewalDate : sub.renewalDate,
      ownerUserId: has('ownerEmail') && d.ownerUserId ? d.ownerUserId : sub.ownerUserId,
      departmentId: has('department') ? deptId : sub.departmentId,
      boughtThrough: has('boughtThrough') ? d.boughtThrough : sub.boughtThrough,
      poNumber: has('poNumber') ? d.poNumber : sub.poNumber,
    };
    await db.updateOne(Subscription, { _id: sub.id }, { $set: patch });
    if (app) {
      await db.updateOne(App, { _id: app.id }, {
        $set: {
          seatsPurchased: seatsPaid, annualCost: patch.yearlyCost, renewalDate: patch.renewalDate, ownerUserId: patch.ownerUserId,
          category: has('category') && d.category ? d.category : app.category,
        },
      });
    }
    return {
      id: sub.id, name: app?.name ?? duplicate.name, action: 'merged', before,
      after: { plan: patch.plan, seatsPaid, pricePerSeat, billingCycle, renewalDate: patch.renewalDate, ownerUserId: patch.ownerUserId, yearlyCost: patch.yearlyCost },
    };
  }

  if (duplicate && norm(duplicate.name) === norm(d.name)) {
    throw unprocessable(`"${d.name}" already exists, so it can only be updated. Add the plan to the name to make a separate one, e.g. "${d.name} Business".`, 'DUPLICATE_NAME');
  }
  const created = await createSubscription(db, {
    name: d.name, vendor: d.vendor, plan: d.plan || 'Standard', seatsPaid: d.seats, pricePerSeat: d.price,
    billingCycle: d.cycle, renewalDate: d.renewalDate, ownerUserId: d.ownerUserId, departmentId: deptId, source: 'MANUAL',
  });
  await db.updateOne(Subscription, { _id: created.id }, { $set: { createdBy: who.id, boughtThrough: d.boughtThrough || null, poNumber: d.poNumber || null } });
  if (d.category) await db.updateOne(App, { name: d.name }, { $set: { category: d.category } });
  return { id: created.id, name: d.name, action: 'created', before: null, after: { seatsPaid: d.seats, pricePerSeat: d.price, billingCycle: d.cycle, renewalDate: d.renewalDate, yearlyCost: yearly(d.seats, d.price, d.cycle) } };
}

// ---------------------------------------------------------------- employee

interface EmpData {
  fullName: string; email: string; employeeCode: string; departmentName: string; status: 'ACTIVE' | 'LEFT' | 'ON_LEAVE';
  leavingDate: string | null; managerEmail: string; type: string; given: Set<string>;
}

async function prepareEmployee(ctx: Ctx, f: Fields): Promise<Prepared<EmpData>> {
  const { db } = ctx;
  const p: Problems = {};
  const fullName = text(p, f, 'fullName', 'Enter their full name', ctx, true);
  const workEmail = email(p, f, 'workEmail', 'Enter their work email', ctx, true);
  const statusRaw = (f.status ?? '').toLowerCase().replace(/[_\s]+/g, '-');
  const status = statusRaw === 'left' ? 'LEFT' : statusRaw === 'on-leave' ? 'ON_LEAVE' : 'ACTIVE';
  if (statusRaw === '' ? ctx.strict : !['active', 'left', 'on-leave'].includes(statusRaw)) p.status = 'Choose Active, Left or On leave';
  // A person who left needs the day they left, even while the form is only being checked
  const leavingDate = day(p, f, 'leavingDate', 'Enter the day they left.', { ...ctx, strict: ctx.strict || status === 'LEFT' }, status === 'LEFT');
  const managerEmail = email(p, f, 'managerEmail', '', ctx, false);
  const employeeCode = text(p, f, 'employeeId', '', ctx, false, 60);
  const departmentName = text(p, f, 'department', '', ctx, false, 100);
  const type = text(p, f, 'type', '', ctx, false, 40);

  const checks: Check[] = [companyCheck(p, f, ctx)];
  checks.push(datesCheck(p, ['leavingDate'], status === 'LEFT' ? (leavingDate ? `Left on ${longDay(leavingDate)}` : '') : 'No dates to check', 'Leaving date is not filled in yet'));

  const people = peopleIndex(await Employee.find(db.scope({})).select('name email departmentId'));
  const existing = workEmail && !p.workEmail ? people.find(workEmail, fullName) : null;
  let duplicate: Duplicate | null = null;
  if (existing) {
    const dept = existing.departmentId ? await db.findById(Department, existing.departmentId) : null;
    duplicate = { id: existing.id, name: existing.name, summary: `${existing.name} is already in your company (${dept?.name ?? 'no team'}, ${existing.email}).` };
  }
  checks.push(duplicate ? row('email', 'Email unique', 'WARN', `${duplicate.name} already has this email`) : row('email', 'Email unique', 'OK', 'No one has this email yet'));

  const seatsHeld = existing ? await db.count(AppSeat, { employeeId: existing.id }) : 0;
  checks.push(
    status !== 'LEFT'
      ? row('seats', 'Still holds seats', 'OK', 'Only matters for people who have left')
      : seatsHeld > 0
        ? row('seats', 'Still holds seats', 'WARN', `Still holds ${plural(seatsHeld, 'seat', 'seats')}. Reassign them from each app's seats list.`)
        : row('seats', 'Still holds seats', 'OK', 'Holds no seats'),
  );
  if (managerEmail && !p.managerEmail && !people.find(managerEmail, '')) checks.push(row('manager', 'Manager matched', 'WARN', 'No one has the manager email yet'));

  return {
    problems: p, checks, duplicate, derived: { seatsHeld },
    data: { fullName, email: workEmail, employeeCode, departmentName, status, leavingDate, managerEmail, type, given: given(f) },
  };
}

async function saveEmployee(ctx: Ctx, who: Who, d: EmpData, duplicate: Duplicate | null, action: DuplicateAction | undefined): Promise<Saved> {
  const { db } = ctx;
  const deptId = await departmentId(db, d.departmentName);
  const left = d.status === 'LEFT';
  if (duplicate && action === 'merge') {
    const emp = await db.findById(Employee, duplicate.id);
    if (!emp) throw notFound('Person not found');
    const before = { name: emp.name, status: emp.status, departmentId: emp.departmentId, leftOn: emp.leftOn };
    const has = (k: string) => d.given.has(k);
    if (has('fullName')) emp.name = d.fullName;
    if (has('department')) emp.departmentId = deptId;
    if (has('status')) {
      emp.status = left ? 'INACTIVE' : 'ACTIVE';
      emp.leftAt = left ? d.leavingDate : null;
      emp.leftOn = left ? d.leavingDate : null;
    }
    if (has('employeeId')) emp.employeeCode = d.employeeCode;
    if (has('managerEmail')) emp.managerEmail = d.managerEmail;
    if (has('type')) emp.employmentType = d.type;
    await emp.save();
    return { id: emp.id, name: emp.name, action: 'merged', before, after: { name: emp.name, status: emp.status, departmentId: emp.departmentId, leftOn: emp.leftOn } };
  }
  if (duplicate && duplicate.summary.includes(d.email)) {
    throw unprocessable('Someone already has this email, so they can only be updated.', 'DUPLICATE_EMAIL');
  }
  const created = await db.create(Employee, {
    name: d.fullName, email: d.email, departmentId: deptId, status: left ? 'INACTIVE' : 'ACTIVE',
    leftAt: left ? d.leavingDate : null, leftOn: left ? d.leavingDate : null,
    employeeCode: d.employeeCode || null, managerEmail: d.managerEmail || null, employmentType: d.type || null,
    source: 'MANUAL', createdBy: who.id,
  });
  return { id: created.id, name: d.fullName, action: 'created', before: null, after: { email: d.email, status: created.status, departmentId: deptId } };
}

// ---------------------------------------------------------------- usage

interface UsageData { employeeId: string | null; appId: string | null; appName: string; lastActive: string; daysActive: number | null; userEmail: string }

async function prepareUsage(ctx: Ctx, f: Fields): Promise<Prepared<UsageData>> {
  const { db } = ctx;
  const p: Problems = {};
  const appName = text(p, f, 'app', 'Enter the app', ctx, true);
  const userEmail = email(p, f, 'userEmail', 'Enter the user’s email', ctx, true);
  const lastActive = day(p, f, 'lastActive', 'Enter the day they were last active', ctx, true);
  const daysActive = whole(p, f, 'daysActive', '', ctx, { max: 30 });
  text(p, f, 'licenceType', '', ctx, false, 60);
  const today = new Date().toISOString().slice(0, 10);
  if (lastActive && lastActive > today) p.lastActive = 'This day is in the future.';

  const checks: Check[] = [companyCheck(p, f, ctx)];
  checks.push(datesCheck(p, ['lastActive'], lastActive ? `Last active ${longDay(lastActive)}` : '', 'Last active day is not filled in yet'));

  const apps = await App.find(db.scope({})).select('name');
  const app = appName ? apps.find((a) => a.name.toLowerCase() === appName.toLowerCase()) : undefined;
  if (appName && !app) p.app = `"${appName}" is not one of your apps yet. Add the subscription first.`;
  checks.push(app ? row('app', 'App linked', 'OK', `Matches ${app.name}`) : row('app', 'App linked', appName ? 'ERROR' : 'WARN', p.app ?? 'App is not filled in yet'));

  const people = peopleIndex(await Employee.find(db.scope({})).select('name email'));
  const person = userEmail && !p.userEmail ? people.find(userEmail, '') : null;
  if (userEmail && !p.userEmail && !person) p.userEmail = 'No one in your company has this email. Add them under Employee first.';
  checks.push(person ? row('owner', 'User matched', 'OK', `${userEmail} → ${person.name}`) : row('owner', 'User matched', userEmail ? 'ERROR' : 'WARN', p.userEmail ?? 'User email is not filled in yet'));

  let duplicate: Duplicate | null = null;
  if (person && app && lastActive && !p.lastActive) {
    const seen = await db.findOne(UsageEvent, { employeeId: person.id, appId: app.id, day: lastActive });
    if (seen) duplicate = { id: seen.id, name: `${person.name} · ${app.name}`, summary: `${person.name} already has usage of ${app.name} on ${longDay(lastActive)}.` };
  }
  checks.push(duplicate ? row('duplicates', 'Duplicates', 'WARN', 'Usage for this day is already saved') : row('duplicates', 'Duplicates', 'OK', 'No earlier entry for this day'));

  return {
    problems: p, checks, duplicate,
    derived: { daysSinceActive: lastActive ? Math.max(0, Math.round((Date.parse(today) - Date.parse(lastActive)) / 86_400_000)) : null },
    data: { employeeId: person?.id ?? null, appId: app?.id ?? null, appName: app?.name ?? appName, lastActive: lastActive ?? '', daysActive, userEmail },
  };
}

/** Days active counts back from the last active day; a day that is already saved is not added twice. */
async function saveUsage(ctx: Ctx, who: Who, d: UsageData, duplicate: Duplicate | null, action: DuplicateAction | undefined): Promise<Saved> {
  const { db } = ctx;
  const days = Math.max(1, d.daysActive ?? 1);
  const wanted = Array.from({ length: days }, (_, i) => shiftDay(d.lastActive, i));
  const have = await UsageEvent.find(db.scope({ employeeId: d.employeeId as string, appId: d.appId as string })).select('usedAt day');
  const seen = new Set(have.map((e) => e.day ?? e.usedAt.toISOString().slice(0, 10)));
  const fresh = wanted.filter((x) => !seen.has(x));
  if (fresh.length) {
    try {
      await db.insertMany(
        UsageEvent,
        fresh.map((x) => ({ employeeId: d.employeeId as string, appId: d.appId as string, day: x, usedAt: new Date(`${x}T12:00:00Z`), source: 'MANUAL', createdBy: who.id })),
        false, // one row per person, app and day
      );
    } catch (err: unknown) {
      const e = err as { code?: number; writeErrors?: Array<{ code?: number }> };
      if (e?.code !== 11000 && !e?.writeErrors?.every((w) => w.code === 11000)) throw err;
    }
  }
  return {
    id: d.employeeId as string, name: d.userEmail, action: duplicate && action === 'merge' ? 'merged' : 'created', before: null,
    after: { app: d.appName, lastActive: d.lastActive, daysAdded: fresh.length },
  };
}

// ---------------------------------------------------------------- invoice

interface InvData { number: string; vendorName: string; vendorId: string | null; appId: string | null; date: string; period: string; amount: number; seats: number | null }
export const INVOICE_FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];

async function prepareInvoice(ctx: Ctx, f: Fields): Promise<Prepared<InvData>> {
  const { db } = ctx;
  const p: Problems = {};
  const number = text(p, f, 'invoiceNumber', 'Enter the invoice number', ctx, true, 80);
  const vendorName = text(p, f, 'vendor', 'Enter the vendor', ctx, true);
  const date = day(p, f, 'invoiceDate', 'Enter the invoice date', ctx, true);
  const period = text(p, f, 'billingPeriod', '', ctx, false, 80);
  const total = amount(p, f, 'amount', 'Enter the invoice amount', ctx, { required: true, positive: true });
  const seats = whole(p, f, 'seatsBilled', '', ctx, { min: 1, max: 1_000_000 });
  const appName = text(p, f, 'app', '', ctx, false);
  if (date && date > new Date().toISOString().slice(0, 10)) p.invoiceDate = 'An invoice cannot be dated in the future.';

  const checks: Check[] = [companyCheck(p, f, ctx)];
  checks.push(datesCheck(p, ['invoiceDate'], date ? `Invoice dated ${longDay(date)}` : '', 'Invoice date is not filled in yet'));

  // Linked: the subscription of this vendor (and this app, when named)
  const vendors = await Vendor.find(db.scope({})).select('name normalisedName mergedIntoId');
  const vendor = vendorName ? vendors.find((v) => !v.mergedIntoId && (v.normalisedName ?? normaliseVendorName(v.name)) === normaliseVendorName(vendorName)) : undefined;
  type SubRow = { id: string; app_id: string; app_name: string; yearly_cost: number; billing_cycle: string };
  let sub: SubRow | undefined;
  if (vendor) {
    const rawSubs = await db.find(Subscription, { vendorId: vendor.id, status: { $ne: 'CANCELLED' } });
    const appDocs = rawSubs.length ? await App.find(db.scope({ _id: { $in: rawSubs.map((s) => s.appId) } })).select('name') : [];
    const appNames = new Map(appDocs.map((a) => [a.id, a.name]));
    const subs: SubRow[] = rawSubs
      .filter((s) => appNames.has(s.appId))
      .map((s) => ({
        id: s.id,
        app_id: s.appId,
        app_name: appNames.get(s.appId)!,
        yearly_cost: s.yearlyCost,
        billing_cycle: s.billingCycle,
      }));
    sub = (appName ? subs.find((s) => sameName(s.app_name, appName)) : undefined) ?? (subs.length === 1 ? subs[0] : undefined);
  }
  checks.push(
    sub
      ? row('linked', 'Linked', 'OK', `Linked to ${sub.app_name}`)
      : row('linked', 'Linked', 'WARN', vendor ? 'Not linked: this vendor has several subscriptions' : 'Not linked: no subscription from this vendor yet'),
  );

  // Price check: a month's or a year's share of what the subscription costs
  if (total && sub && sub.yearly_cost > 0) {
    const expected = sub.billing_cycle === 'MONTHLY' ? sub.yearly_cost / 12 : sub.yearly_cost;
    const off = Math.abs(total - expected) / expected;
    checks.push(
      off <= 0.25
        ? row('price', 'Price check', 'OK', `${formatInr(total)} is close to the ${formatInr(expected)} expected`)
        : row('price', 'Price check', 'WARN', `${formatInr(total)} is ${Math.round(off * 100)}% ${total > expected ? 'above' : 'below'} the ${formatInr(expected)} expected`),
    );
  } else checks.push(row('price', 'Price check', total ? 'OK' : 'WARN', total ? `Amount ${formatInr(total)}` : 'No amount yet'));

  let duplicate: Duplicate | null = null;
  if (number) {
    const existing = await db.findOne(Invoice, { invoiceNumber: { $regex: `^${escapeRegex(number)}$`, $options: 'i' } });
    if (existing) {
      duplicate = { id: existing.id, name: existing.invoiceNumber, summary: `Invoice ${existing.invoiceNumber} is already saved (${formatInr(existing.amount)}, dated ${longDay(existing.invoiceDate)}).` };
    }
  }
  checks.push(duplicate ? row('duplicates', 'Duplicates', 'WARN', `Invoice ${number} is already saved`) : row('duplicates', 'Duplicates', 'OK', 'No invoice with this number'));

  return {
    problems: p, checks, duplicate, derived: { amount: total, amountFormatted: total === null ? null : formatInr(total) },
    data: { number, vendorName, vendorId: vendor?.id ?? null, appId: sub?.app_id ?? null, date: date ?? '', period, amount: total ?? 0, seats },
  };
}

async function saveInvoice(ctx: Ctx, who: Who, d: InvData, duplicate: Duplicate | null, action: DuplicateAction | undefined, file?: UploadedFile | null): Promise<Saved> {
  const { db } = ctx;
  if (duplicate && action === 'merge') {
    const inv = await db.findById(Invoice, duplicate.id);
    if (!inv) throw notFound('Invoice not found');
    const before = { amount: inv.amount, invoiceDate: inv.invoiceDate, billingPeriod: inv.billingPeriod, seatsBilled: inv.seatsBilled };
    await db.updateOne(Invoice, { _id: inv.id }, {
      $set: {
        amount: d.amount, invoiceDate: d.date, billingPeriod: d.period || inv.billingPeriod, seatsBilled: d.seats ?? inv.seatsBilled,
        ...(file ? { fileName: file.name, fileMime: file.mime, fileData: file.data } : {}),
      },
    });
    return { id: inv.id, name: inv.invoiceNumber, action: 'merged', before, after: { amount: d.amount, invoiceDate: d.date } };
  }
  const vendorId = d.vendorId ?? (await vendorFor(db, d.vendorName)).id;
  const created = await db.create(Invoice, {
    invoiceNumber: d.number, vendorId, appId: d.appId, invoiceDate: d.date, billingPeriod: d.period || null, amount: d.amount,
    seatsBilled: d.seats, fileName: file?.name ?? null, fileMime: file?.mime ?? null, fileData: file?.data ?? null, source: 'MANUAL', createdBy: who.id,
  });
  // The invoice is spend: it shows in the spend numbers for its month
  await db.create(SpendRecord, { appId: d.appId, vendorId, amount: d.amount, periodStart: `${d.date.slice(0, 7)}-01`, source: 'MANUAL', createdBy: who.id });
  return { id: created.id, name: d.number, action: 'created', before: null, after: { amount: d.amount, invoiceDate: d.date, vendorId } };
}

// ---------------------------------------------------------------- contract / PO

interface ConData { number: string; vendorName: string; vendorId: string | null; start: string; end: string; value: number | null; seats: number | null; autoRenews: boolean; noticeDays: number | null }

async function prepareContract(ctx: Ctx, f: Fields): Promise<Prepared<ConData>> {
  const { db } = ctx;
  const p: Problems = {};
  const number = text(p, f, 'contractNumber', 'Enter the PO or contract number', ctx, true, 80);
  const vendorName = text(p, f, 'vendor', 'Enter the vendor', ctx, true);
  const start = day(p, f, 'startDate', 'Enter the contract start date', ctx, true);
  const end = day(p, f, 'endDate', 'Enter the contract end date', ctx, true);
  if (start && end && end <= start) p.endDate = 'The end date must come after the start date.';
  const value = amount(p, f, 'totalValue', '', ctx);
  const seats = whole(p, f, 'seats', '', ctx, { min: 1, max: 1_000_000 });
  const autoRenews = yesNo(p, f, 'autoRenews', false);
  const noticeDays = whole(p, f, 'noticeDays', '', ctx, { max: 365 });

  const checks: Check[] = [companyCheck(p, f, ctx)];
  checks.push(datesCheck(p, ['startDate', 'endDate'], start && end ? `${longDay(start)} to ${longDay(end)}` : '', 'Dates are not filled in yet'));

  const vendors = await Vendor.find(db.scope({})).select('name normalisedName mergedIntoId');
  const vendor = vendorName ? vendors.find((v) => !v.mergedIntoId && (v.normalisedName ?? normaliseVendorName(v.name)) === normaliseVendorName(vendorName)) : undefined;
  checks.push(vendor ? row('linked', 'Linked', 'OK', `Linked to ${vendor.name}`) : row('linked', 'Linked', 'WARN', vendorName ? 'New vendor. It will be added.' : 'Vendor is not filled in yet'));

  // Notice deadline = end - notice days
  const deadline = end && noticeDays ? shiftDay(end, noticeDays) : null;
  const today = new Date().toISOString().slice(0, 10);
  checks.push(
    !noticeDays
      ? row('notice', 'Notice period', 'WARN', 'No notice period. Renewal reminders will use 30 days.')
      : deadline && deadline < today
        ? row('notice', 'Notice period', 'WARN', `The notice deadline, ${longDay(deadline)}, has already passed`)
        : row('notice', 'Notice period', 'OK', deadline ? `Tell the vendor by ${longDay(deadline)}` : `${noticeDays} days before the end`),
  );

  let duplicate: Duplicate | null = null;
  if (number) {
    const existing = await db.findOne(Contract, { reference: { $regex: `^${escapeRegex(number)}$`, $options: 'i' } });
    if (existing) duplicate = { id: existing.id, name: existing.reference ?? number, summary: `${existing.reference} is already saved (ends ${longDay(existing.endDate)}).` };
  }
  checks.push(duplicate ? row('duplicates', 'Duplicates', 'WARN', `${number} is already saved`) : row('duplicates', 'Duplicates', 'OK', 'No contract with this number'));

  return {
    problems: p, checks, duplicate,
    derived: { noticeDeadline: deadline, contractValue: value, contractValueFormatted: value === null ? null : formatInr(value) },
    data: { number, vendorName, vendorId: vendor?.id ?? null, start: start ?? '', end: end ?? '', value, seats, autoRenews, noticeDays },
  };
}

async function saveContract(ctx: Ctx, who: Who, d: ConData, duplicate: Duplicate | null, action: DuplicateAction | undefined): Promise<Saved> {
  const { db } = ctx;
  if (duplicate && action === 'merge') {
    const c = await db.findById(Contract, duplicate.id);
    if (!c) throw notFound('Contract not found');
    const before = { startDate: c.startDate, endDate: c.endDate, value: c.value, noticeDays: c.noticeDays };
    const nextValue = d.value ?? c.value;
    const nextNoticeDays = d.noticeDays ?? c.noticeDays;
    await db.updateOne(Contract, { _id: c.id }, {
      $set: {
        startDate: d.start, endDate: d.end, value: nextValue, noticeDays: nextNoticeDays, autoRenew: d.autoRenews, seats: d.seats ?? c.seats,
      },
    });
    return { id: c.id, name: c.reference ?? d.number, action: 'merged', before, after: { startDate: d.start, endDate: d.end, value: nextValue, noticeDays: nextNoticeDays } };
  }
  const vendorId = d.vendorId ?? (await vendorFor(db, d.vendorName)).id;
  const created = await db.create(Contract, {
    vendorId, reference: d.number, startDate: d.start, endDate: d.end, value: d.value ?? 0, noticeDays: d.noticeDays ?? 30, autoRenew: d.autoRenews,
    seats: d.seats, extractedBy: 'MANUAL', source: 'MANUAL', createdBy: who.id,
  });
  return { id: created.id, name: d.number, action: 'created', before: null, after: { startDate: d.start, endDate: d.end, value: d.value, vendorId } };
}

// ---------------------------------------------------------------- the entry points

export interface Who {
  id: string;
  role: Role;
}
export interface UploadedFile {
  name: string;
  mime: string;
  data: Buffer;
}

type PreparedAny =
  | ({ kind: 'subscription' } & Prepared<SubData>)
  | ({ kind: 'employee' } & Prepared<EmpData>)
  | ({ kind: 'usage' } & Prepared<UsageData>)
  | ({ kind: 'invoice' } & Prepared<InvData>)
  | ({ kind: 'contract' } & Prepared<ConData>);

async function prepare(kind: ManualKind, ctx: Ctx, f: Fields): Promise<PreparedAny> {
  switch (kind) {
    case 'subscription': return { kind, ...(await prepareSubscription(ctx, f)) };
    case 'employee': return { kind, ...(await prepareEmployee(ctx, f)) };
    case 'usage': return { kind, ...(await prepareUsage(ctx, f)) };
    case 'invoice': return { kind, ...(await prepareInvoice(ctx, f)) };
    case 'contract': return { kind, ...(await prepareContract(ctx, f)) };
  }
}

async function contextFor(db: TenantDb, strict: boolean): Promise<Ctx> {
  const merchant = await Merchant.findById(db.merchantId);
  if (!merchant) throw notFound('Company not found');
  return { db, merchant, strict };
}

export function assertMayAdd(kind: ManualKind, role: Role) {
  if (!KIND_ROLES[kind].includes(role)) throw forbidden('You cannot add this kind of record');
}

/** Runs the checks for one record. Nothing is written except the idempotent subscription mirror of apps. */
export async function checkManual(db: TenantDb, kind: ManualKind, f: Fields) {
  const p = await prepare(kind, await contextFor(db, false), f);
  return { checks: p.checks, duplicate: p.duplicate, derived: p.derived };
}

export type SaveOutcome =
  | { kind: 'duplicate'; duplicate: Duplicate }
  | { kind: 'saved'; saved: Saved; entity: string };

const ENTITY: Record<ManualKind, string> = { subscription: 'Subscription', employee: 'Employee', usage: 'Usage', invoice: 'Invoice', contract: 'Contract' };

/** Saves one record. Throws 400 with the field messages while any check is an ERROR; answers with the duplicate when one exists and no choice was made. */
export async function saveManual(db: TenantDb, who: Who, kind: ManualKind, f: Fields, action?: DuplicateAction, file?: UploadedFile | null): Promise<SaveOutcome> {
  const ctx = await contextFor(db, true);
  const p = await prepare(kind, ctx, f);
  if (Object.keys(p.problems).length) throw validation(p.problems, 'Some fields need fixing');
  if (p.duplicate && !action) return { kind: 'duplicate', duplicate: p.duplicate };

  let saved: Saved;
  switch (p.kind) {
    case 'subscription': saved = await saveSubscription(ctx, who, p.data, p.duplicate, action); break;
    case 'employee': saved = await saveEmployee(ctx, who, p.data, p.duplicate, action); break;
    case 'usage': saved = await saveUsage(ctx, who, p.data, p.duplicate, action); break;
    case 'invoice': saved = await saveInvoice(ctx, who, p.data, p.duplicate, action, file); break;
    case 'contract': saved = await saveContract(ctx, who, p.data, p.duplicate, action); break;
  }
  return { kind: 'saved', saved, entity: ENTITY[kind] };
}

// ---------------------------------------------------------------- missing prices

export async function missingPrices(db: TenantDb) {
  await syncFromApps(db);
  const subs = await db.find(Subscription, { status: { $ne: 'CANCELLED' }, pricePerSeat: { $lte: 0 } });
  const apps = subs.length ? await App.find(db.scope({ _id: { $in: subs.map((s) => s.appId) } })).select('name') : [];
  const appNames = new Map(apps.map((a) => [a.id, a.name]));
  const items = subs
    .filter((s) => appNames.has(s.appId))
    .map((s) => ({
      id: s.id,
      app: appNames.get(s.appId)!,
      seats: s.seatsPaid,
      renewsOn: s.renewalDate,
      billingCycle: s.billingCycle === 'MONTHLY' ? 'monthly' : 'yearly',
    }))
    .sort((a, b) => a.app.localeCompare(b.app));
  return { items };
}

export interface PriceInput {
  id: string;
  pricePerSeat: number;
  billingCycle: 'MONTHLY' | 'YEARLY';
}

/** Sets prices in one batch. Any id that is not this company's is a 404 and nothing is changed. */
export async function setPrices(db: TenantDb, items: PriceInput[]) {
  const subs = await db.find(Subscription, { _id: { $in: items.map((i) => i.id) } });
  if (subs.length !== new Set(items.map((i) => i.id)).size) throw notFound('Subscription not found');
  const changes: { id: string; app: string; before: Record<string, unknown>; after: Record<string, unknown> }[] = [];
  for (const item of items) {
    const sub = subs.find((s) => s.id === item.id) as Subscription;
    const cost = yearly(sub.seatsPaid, item.pricePerSeat, item.billingCycle);
    const before = { pricePerSeat: sub.pricePerSeat, billingCycle: sub.billingCycle, yearlyCost: sub.yearlyCost };
    await db.updateOne(Subscription, { _id: sub.id }, { $set: { pricePerSeat: item.pricePerSeat, billingCycle: item.billingCycle, yearlyCost: cost } });
    const app = await db.findById(App, sub.appId);
    if (app) await db.updateOne(App, { _id: app.id }, { $set: { annualCost: cost } });
    changes.push({ id: sub.id, app: app?.name ?? 'App', before, after: { pricePerSeat: item.pricePerSeat, billingCycle: item.billingCycle, yearlyCost: cost } });
  }
  return changes;
}

// ---------------------------------------------------------------- a connected system sends the same record later

/**
 * The connected system's data wins over a manual entry: its values overwrite the manual ones, the record is no longer
 * "manual", and whoever added it is told. Returns true when a manual record was taken over.
 */
export async function applyConnectorSubscription(
  db: TenantDb,
  system: string,
  record: { name: string; seatsPaid?: number; pricePerSeat?: number; billingCycle?: 'MONTHLY' | 'YEARLY'; renewalDate?: string | null },
): Promise<boolean> {
  const app = await db.findOne(App, { name: record.name });
  const sub = app ? await db.findOne(Subscription, { appId: app.id }) : null;
  if (!app || !sub || sub.source !== 'MANUAL') return false;
  const seatsPaid = record.seatsPaid ?? sub.seatsPaid;
  const pricePerSeat = record.pricePerSeat ?? sub.pricePerSeat;
  const billingCycle = record.billingCycle ?? sub.billingCycle;
  const yearlyCost = yearly(seatsPaid, pricePerSeat, billingCycle);
  const renewalDate = record.renewalDate === undefined ? sub.renewalDate : record.renewalDate;
  await db.updateOne(Subscription, { _id: sub.id }, { $set: { seatsPaid, pricePerSeat, billingCycle, yearlyCost, renewalDate, source: 'INTEGRATION' } });
  await db.updateOne(App, { _id: app.id }, { $set: { seatsPurchased: seatsPaid, annualCost: yearlyCost, renewalDate } });
  if (sub.createdBy) {
    await notify([sub.createdBy], 'manual.overwritten', `${app.name} was updated by ${system}`, `${system} sent this subscription, so its numbers replaced the ones you added by hand.`, 'subscriptions');
  }
  return true;
}
