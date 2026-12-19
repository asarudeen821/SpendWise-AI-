import { AppError, conflict, notFound, unprocessable, validation } from '../../lib/errors';
import { moneyOut } from '../../lib/money';
import type { TenantDb } from '../../lib/tenant';
import { App, Application, DiscoveryEvent, Employee, Membership, Saving, User, Vendor } from '../../models';
import type { ApplicationStatus, FlagAction, FoundBy, LastDecision } from '../../models/Application';
import { normaliseVendorName } from '../../models/Vendor';
import type {
  ApproveInput,
  AskOwnerInput,
  CreateApplicationInput,
  FlagInput,
  ListApplicationsQuery,
} from '../../validators/applications';
import { appKey } from './dictionary';
import { advice, foundVia, moveLabel, type RowFacts } from './describe';

const DAY = 24 * 3600 * 1000;
export const UNDO_WINDOW_MS = 10 * 60 * 1000;
const OWNER_ROLES = ['OWNER', 'ADMIN', 'APP_OWNER', 'PROCUREMENT', 'FINANCE'] as const;

interface Row {
  id: string;
  name: string;
  category: string | null;
  found_by: FoundBy[];
  first_seen_at: Date;
  users_30d: number;
  status: ApplicationStatus;
  review_requested_at: Date | null;
  flag_action: FlagAction | null;
  subs: number;
  seats_used: number;
  seats_purchased: number;
  owner_id: string | null;
  owner_name: string | null;
  sso_people: number;
  sso_provider: string | null;
  card_payments: number;
  expense_people: number;
  alt_id: string | null;
  alt_name: string | null;
  alt_status: ApplicationStatus | null;
  requested_by: string | null;
  yearly_spend: number;
  overlaps_application_id: string | null;
  outside_spend: number;
}

const shortName = (name: string) => {
  const plain = name.replace(/\s*\(.*\)\s*$/, '').trim();
  const [first, ...rest] = plain.split(/\s+/);
  return rest.length ? `${first} ${rest[rest.length - 1][0]}.` : first;
};

function serializeRow(r: Row) {
  const spend = Number(r.yearly_spend);
  const facts: RowFacts = {
    name: r.name,
    status: r.status,
    foundBy: r.found_by,
    subscriptions: r.subs,
    seatsUsed: r.seats_used,
    seatsPurchased: r.seats_purchased,
    ssoPeople: r.sso_people,
    ssoProvider: r.sso_provider,
    cardPayments: r.card_payments,
    expensePeople: r.expense_people,
    reviewRequestedAt: r.review_requested_at,
    flagAction: r.flag_action,
    alternativeName: r.alt_name,
    alternativeApproved: r.alt_status === 'APPROVED',
  };
  return {
    id: r.id,
    name: r.name,
    category: r.category,
    owner: r.owner_id && r.owner_name ? { id: r.owner_id, name: shortName(r.owner_name) } : null,
    requestedBy: r.requested_by ? shortName(r.requested_by) : null,
    status: r.status,
    foundBy: r.found_by,
    foundVia: foundVia(facts),
    users: r.status === 'APPROVED' && r.subs > 0 ? r.seats_used : r.users_30d,
    subscriptions: r.subs,
    yearlySpend: moneyOut(spend),
    freePlan: r.status !== 'APPROVED' && spend === 0,
    advice: advice(facts),
    alternative:
      r.alt_id && r.alt_name && r.alt_status === 'APPROVED'
        ? { id: r.alt_id, name: r.alt_name, label: moveLabel(r.name, r.alt_name) }
        : null,
    flagAction: r.flag_action,
    reviewRequestedAt: r.review_requested_at ? new Date(r.review_requested_at).toISOString() : null,
    firstSeenAt: new Date(r.first_seen_at).toISOString(),
  };
}
export type ApplicationItem = ReturnType<typeof serializeRow>;

const encodeCursor = (spend: number, id: string) => Buffer.from(JSON.stringify([spend.toFixed(2), id])).toString('base64url');
function decodeCursor(cursor: string): { spend: number; id: string } {
  try {
    const [spend, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof spend !== 'string' || !/^-?\d+(\.\d+)?$/.test(spend) || typeof id !== 'string') throw new Error();
    return { spend: Number(spend), id };
  } catch {
    throw validation({ cursor: 'Invalid cursor' });
  }
}

async function buildAllRows(db: TenantDb, onlyId?: string): Promise<Row[]> {
  const [applications, subApps, events, employees] = await Promise.all([
    onlyId ? db.find(Application, { _id: onlyId }).lean() : db.find(Application).lean(),
    db.find(App, { status: { $ne: 'RETIRED' }, applicationId: { $ne: null }, ...(onlyId ? { applicationId: onlyId } : {}) }).lean(),
    db.find(DiscoveryEvent, { applicationId: { $ne: null }, ...(onlyId ? { applicationId: onlyId } : {}) }).lean(),
    db.find(Employee).select('_id name').lean(),
  ]);

  // Load alternative applications if onlyId is set
  const altIds = applications
    .map((a) => a.replacedByApplicationId ?? a.overlapsApplicationId)
    .filter((x): x is string => !!x);
  const altApps = onlyId && altIds.length
    ? await db.find(Application, { _id: { $in: altIds } }).lean()
    : applications;
  const appMap = new Map(altApps.map((a) => [a._id, a]));
  const empMap = new Map(employees.map((e) => [e._id, e.name]));

  const subsByApp = new Map<string, typeof subApps>();
  for (const p of subApps) {
    if (!p.applicationId) continue;
    const list = subsByApp.get(p.applicationId) ?? [];
    list.push(p);
    subsByApp.set(p.applicationId, list);
  }

  const evByApp = new Map<string, typeof events>();
  for (const ev of events) {
    if (!ev.applicationId) continue;
    const list = evByApp.get(ev.applicationId) ?? [];
    list.push(ev);
    evByApp.set(ev.applicationId, list);
  }

  const ownerIds = new Set<string>();
  for (const a of applications) {
    if (a.reviewOwnerUserId) ownerIds.add(a.reviewOwnerUserId);
    for (const p of subsByApp.get(a._id) ?? []) {
      if (p.ownerUserId) ownerIds.add(p.ownerUserId);
    }
  }
  const users = ownerIds.size
    ? await User.find({ _id: { $in: [...ownerIds] } }).select('_id name').lean()
    : [];
  const userMap = new Map(users.map((u) => [u._id, u.name]));

  return applications.map((a) => {
    const subs = (subsByApp.get(a._id) ?? []).sort((x, y) => Number(y.annualCost) - Number(x.annualCost));
    const subOwner = subs.find((s) => s.ownerUserId)?.ownerUserId ?? null;
    const ownerId = subOwner ?? a.reviewOwnerUserId ?? null;
    const subCost = subs.reduce((n, p) => n + Number(p.annualCost), 0);
    const seatsUsed = subs.reduce((n, p) => n + Number(p.seatsUsed), 0);
    const seatsPurchased = subs.reduce((n, p) => n + Number(p.seatsPurchased), 0);

    const appEvents = evByApp.get(a._id) ?? [];
    const ssoEmails = new Set<string>();
    const expEmails = new Set<string>();
    let ssoProvider: string | null = null;
    let cardPayments = 0;
    for (const ev of appEvents) {
      if (ev.source === 'SSO') {
        if (ev.employeeEmail) ssoEmails.add(ev.employeeEmail);
        if (ev.provider && (!ssoProvider || ev.provider > ssoProvider)) ssoProvider = ev.provider;
      } else if (ev.source === 'CARD') {
        cardPayments += 1;
      } else if (ev.source === 'EXPENSE' && ev.employeeEmail) {
        expEmails.add(ev.employeeEmail);
      }
    }

    const altRefId = a.replacedByApplicationId ?? a.overlapsApplicationId ?? null;
    const alt = altRefId ? appMap.get(altRefId) : undefined;
    const yearlySpend = subs.length > 0 ? Math.round(subCost * 100) / 100 : Math.round(Number(a.outsideSpend) * 100) / 100;

    return {
      id: a._id,
      name: a.name,
      category: a.category,
      found_by: (a.foundBy ?? []) as FoundBy[],
      first_seen_at: new Date(a.firstSeenAt),
      users_30d: a.users30d,
      status: a.status,
      review_requested_at: a.reviewRequestedAt ? new Date(a.reviewRequestedAt) : null,
      flag_action: a.flagAction,
      subs: subs.length,
      seats_used: seatsUsed,
      seats_purchased: seatsPurchased,
      owner_id: ownerId,
      owner_name: ownerId ? (userMap.get(ownerId) ?? null) : null,
      sso_people: ssoEmails.size,
      sso_provider: ssoProvider,
      card_payments: cardPayments,
      expense_people: expEmails.size,
      alt_id: alt ? alt._id : null,
      alt_name: alt ? alt.name : null,
      alt_status: alt ? alt.status : null,
      requested_by: a.requestedByEmployeeId ? (empMap.get(a.requestedByEmployeeId) ?? null) : null,
      yearly_spend: yearlySpend,
      overlaps_application_id: a.overlapsApplicationId,
      outside_spend: Number(a.outsideSpend),
    };
  });
}

function monthStartIst(): Date {
  const istDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  return new Date(`${istDay.slice(0, 7)}-01T00:00:00+05:30`);
}

function computeKpisAndCounts(rows: Row[]) {
  const monthStart = monthStartIst();
  let inUse = 0;
  let paid = 0;
  let approved = 0;
  let notApproved = 0;
  let notApprovedSpend = 0;
  let overlapping = 0;
  let foundThisMonth = 0;
  let notApprovedOnly = 0;
  let underReview = 0;
  let blocked = 0;
  let sso = 0;
  let card = 0;

  for (const r of rows) {
    if (r.status !== 'BLOCKED') {
      inUse += 1;
      if (r.subs > 0) paid += 1;
      if (r.overlaps_application_id) overlapping += 1;
    }
    if (r.status === 'APPROVED') approved += 1;
    if (r.status === 'NOT_APPROVED' || r.status === 'UNDER_REVIEW') {
      notApproved += 1;
      notApprovedSpend += r.outside_spend;
    }
    if (r.first_seen_at >= monthStart && r.status !== 'APPROVED') foundThisMonth += 1;
    if (r.status === 'NOT_APPROVED') notApprovedOnly += 1;
    if (r.status === 'UNDER_REVIEW') underReview += 1;
    if (r.status === 'BLOCKED') blocked += 1;
    if (r.found_by.includes('SSO')) sso += 1;
    if (r.found_by.includes('CARD')) card += 1;
  }

  return {
    kpis: {
      inUse,
      paid,
      freeOrPersonal: inUse - paid,
      approved,
      notApproved,
      notApprovedYearlySpend: moneyOut(notApprovedSpend),
      overlapping,
      foundThisMonth,
    },
    counts: {
      all: rows.length,
      approved,
      notApproved: notApprovedOnly,
      underReview,
      blocked,
      sso,
      card,
    },
  };
}

export async function listApplications(db: TenantDb, q: ListApplicationsQuery) {
  const allRows = await buildAllRows(db);
  const qLower = q.q?.toLowerCase() ?? null;

  const filtered = allRows
    .filter((r) => {
      if (q.status && r.status !== q.status) return false;
      if (q.foundBy && !r.found_by.includes(q.foundBy)) return false;
      if (qLower && !r.name.toLowerCase().includes(qLower) && !(r.category ?? '').toLowerCase().includes(qLower)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.yearly_spend - a.yearly_spend || b.id.localeCompare(a.id));

  const afterCursor = q.cursor
    ? (() => {
        const c = decodeCursor(q.cursor);
        return filtered.filter((r) => r.yearly_spend < c.spend || (r.yearly_spend === c.spend && r.id < c.id));
      })()
    : filtered;

  const page = afterCursor.slice(0, q.limit);
  const hasMore = afterCursor.length > q.limit;
  const last = page[page.length - 1];

  return {
    items: page.map(serializeRow),
    nextCursor: hasMore && last ? encodeCursor(last.yearly_spend, last.id) : null,
    total: filtered.length,
    ...computeKpisAndCounts(allRows),
  };
}

export async function getApplicationItem(db: TenantDb, id: string) {
  const [row] = await buildAllRows(db, id);
  if (!row) throw notFound('App not found');
  return serializeRow(row);
}

export async function applicationOptions(db: TenantDb) {
  const [members, alternatives] = await Promise.all([
    Membership.find({ merchantId: db.merchantId, role: { $in: [...OWNER_ROLES] } }),
    db.find(Application, { status: 'APPROVED' }).sort({ name: 1 }),
  ]);
  const users = members.length
    ? await User.find({ _id: { $in: members.map((m) => m.userId) } }).select('_id name').lean()
    : [];
  const userMap = new Map(users.map((u) => [u._id, u]));

  return {
    owners: members
      .map((m) => {
        const u = userMap.get(m.userId);
        return u ? { id: u._id, name: u.name, role: m.role } : null;
      })
      .filter((o): o is { id: string; name: string; role: (typeof members)[number]['role'] } => o !== null)
      .sort((a, b) => a.name.localeCompare(b.name)),
    alternatives: alternatives.map((a) => ({ id: a.id, name: a.name, category: a.category })),
  };
}

// ---------------------------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------------------------

async function loadApplication(db: TenantDb, id: string) {
  const app = await db.findById(Application, id);
  if (!app) throw notFound('App not found');
  return app;
}

async function ownerName(db: TenantDb, userId: string) {
  const m = await Membership.findOne({ userId, merchantId: db.merchantId }).lean();
  const u = m ? await User.findById(userId).select('name').lean() : null;
  if (!m || !u) throw unprocessable('The owner must be a member of this company', 'OWNER_NOT_MEMBER');
  return shortName(u.name);
}

function assertPending(app: Application) {
  if (app.status === 'APPROVED') throw new AppError(409, 'ALREADY_APPROVED', `${app.name} is already approved`);
  if (app.status === 'BLOCKED') throw unprocessable(`${app.name} is blocked. Undo the block first.`, 'APP_BLOCKED');
}

async function createSubscription(db: TenantDb, app: Application, input: ApproveInput, now: Date) {
  let name = app.name;
  if (await db.findOne(App, { name }).lean()) {
    name = input.plan ? `${app.name} (${input.plan})` : '';
    if (!name || (await db.findOne(App, { name }).lean())) {
      throw conflict(`A subscription named "${app.name}" already exists. Add a plan name to tell them apart.`);
    }
  }
  const vendor =
    (await db.findOne(Vendor, { normalisedName: normaliseVendorName(app.name) })) ??
    (await db.findOne(Vendor, { normalisedName: normaliseVendorName(app.name.split(' ')[0]) }));
  const seats = input.seats ?? Math.max(app.users30d, 1);
  return db.create(App, {
    name,
    applicationId: app.id,
    vendorId: vendor?.id ?? null,
    ownerUserId: input.ownerUserId,
    category: app.category,
    annualCost: input.yearlyCost ?? app.outsideSpend,
    seatsPurchased: seats,
    seatsUsed: Math.min(app.users30d, seats),
    renewalDate: new Date(now.getTime() + 365 * DAY).toISOString().slice(0, 10),
  });
}

const decisionOf = (d: Omit<LastDecision, 'at'>, now: Date): LastDecision => ({ ...d, at: now.toISOString() });

export async function approveApplication(db: TenantDb, id: string, input: ApproveInput, actorId: string, now = new Date()) {
  const app = await loadApplication(db, id);
  assertPending(app);
  const owner = await ownerName(db, input.ownerUserId);
  const subscription = await createSubscription(db, app, input, now);
  const prev = { status: app.status, foundBy: app.foundBy, owner: app.reviewOwnerUserId };

  app.status = 'APPROVED';
  app.foundBy = app.foundBy.includes('PROCUREMENT') ? app.foundBy : [...app.foundBy, 'PROCUREMENT'];
  app.reviewOwnerUserId = null;
  app.lastDecision = decisionOf(
    {
      action: 'approve',
      prevStatus: prev.status,
      prevFoundBy: prev.foundBy,
      prevOwnerUserId: prev.owner,
      subscriptionId: subscription.id,
      by: actorId,
    },
    now,
  );
  await app.save();
  return { app, subscription, owner };
}

export async function createApplication(db: TenantDb, input: CreateApplicationInput, now = new Date()) {
  const key = appKey(input.name);
  if (!key) throw validation({ name: 'Enter a name with letters or numbers' });
  if (await db.findOne(Application, { normalisedName: key }).lean()) {
    throw conflict(`${input.name} is already in the list`);
  }
  const owner = await ownerName(db, input.ownerUserId);
  const app = await db.create(Application, {
    name: input.name,
    normalisedName: key,
    category: input.category ?? null,
    foundBy: ['PROCUREMENT'],
    firstSeenAt: now,
    status: 'APPROVED',
  });
  const subscription = await createSubscription(db, app, input, now);
  return { app, subscription, owner };
}

async function appAudience(db: TenantDb, id: string) {
  const events = await db.find(DiscoveryEvent, { applicationId: id, employeeEmail: { $ne: null } }).select('employeeEmail').lean();
  const emails = [...new Set(events.map((e) => e.employeeEmail!).filter(Boolean))];
  if (emails.length === 0) return { emails: [], userIds: [] };

  const [users, memberships] = await Promise.all([
    User.find({ email: { $in: emails } }).select('_id email').lean(),
    Membership.find({ merchantId: db.merchantId }).select('userId').lean(),
  ]);
  const memberSet = new Set(memberships.map((m) => m.userId));
  const userIds = users.filter((u) => memberSet.has(u._id)).map((u) => u._id);
  return { emails, userIds };
}

export async function flagApplication(db: TenantDb, id: string, input: FlagInput, actorId: string, now = new Date()) {
  const app = await loadApplication(db, id);
  if (app.status === 'APPROVED') {
    throw unprocessable(`${app.name} is approved. Manage it from Subscriptions.`, 'APP_APPROVED');
  }
  if (app.status === 'BLOCKED') throw new AppError(409, 'ALREADY_BLOCKED', `${app.name} is already blocked`);

  const alternativeId = input.action === 'REPLACE' ? input.alternativeAppId : undefined;
  let alternative: Application | null = null;
  if (alternativeId) {
    alternative = await db.findById(Application, alternativeId);
    if (!alternative || alternative.status !== 'APPROVED' || alternative.id === app.id) {
      throw unprocessable('Choose an approved app to move people to', 'ALTERNATIVE_NOT_APPROVED');
    }
  }

  const item = await getApplicationItem(db, app.id);
  let savingId: string | undefined;
  if (alternative) {
    const target = await db.findOne(App, { applicationId: alternative.id, status: { $ne: 'RETIRED' } }).sort({ annualCost: -1 });
    const saving = await db.create(Saving, {
      appId: target?.id ?? null,
      type: 'CONSOLIDATE',
      title: `Consolidate ${app.name} into ${alternative.name}`,
      amount: item.yearlySpend.value,
      status: 'OPEN',
    });
    savingId = saving.id;
  }

  const audience = await appAudience(db, app.id);
  app.lastDecision = decisionOf({ action: 'flag', prevStatus: app.status, savingId, by: actorId }, now);
  app.status = 'BLOCKED';
  app.flagAction = input.action;
  app.replacedByApplicationId = alternative?.id ?? null;
  await app.save();

  const title = alternative ? `Move from ${app.name} to ${alternative.name}` : `Stop using ${app.name}`;
  const body = alternative
    ? `${app.name} isn't approved. Please move your work to ${alternative.name}, which the company already pays for.${input.note ? ` ${input.note}` : ''}`
    : `${app.name} isn't approved and has been blocked. Please move your work out of it.${input.note ? ` ${input.note}` : ''}`;
  return { app, alternative, savingId, amount: item.yearlySpend.value, audience, title, body };
}

export async function askOwner(db: TenantDb, id: string, input: AskOwnerInput, actorId: string, now = new Date()) {
  const app = await loadApplication(db, id);
  assertPending(app);
  const owner = await ownerName(db, input.ownerUserId);
  app.lastDecision = decisionOf(
    {
      action: 'ask-owner',
      prevStatus: app.status,
      prevOwnerUserId: app.reviewOwnerUserId,
      prevReviewRequestedAt: app.reviewRequestedAt?.toISOString() ?? null,
      by: actorId,
    },
    now,
  );
  app.status = 'UNDER_REVIEW';
  app.reviewOwnerUserId = input.ownerUserId;
  app.reviewRequestedAt = now;
  await app.save();
  return { app, owner };
}

export async function undoDecision(db: TenantDb, id: string, actorId: string, now = new Date()) {
  const app = await loadApplication(db, id);
  const d = app.lastDecision;
  if (!d || d.by !== actorId || now.getTime() - Date.parse(d.at) > UNDO_WINDOW_MS) {
    throw unprocessable('This can no longer be undone', 'UNDO_EXPIRED');
  }

  if (d.action === 'approve' && d.subscriptionId) {
    const sub = await db.findById(App, d.subscriptionId);
    if (sub) {
      if (sub.updatedAt.getTime() - sub.createdAt.getTime() > 1000) {
        throw unprocessable('The subscription was changed since, so this can no longer be undone', 'UNDO_EXPIRED');
      }
      await db.deleteOne(App, { _id: sub.id });
    }
    app.status = d.prevStatus;
    app.foundBy = d.prevFoundBy ?? app.foundBy;
    app.reviewOwnerUserId = d.prevOwnerUserId ?? null;
    app.lastDecision = null;
    await app.save();
  } else if (d.action === 'flag') {
    if (d.savingId) {
      const saving = await db.findById(Saving, d.savingId);
      if (saving && saving.status !== 'OPEN') {
        throw unprocessable('The savings idea was decided since, so this can no longer be undone', 'UNDO_EXPIRED');
      }
      if (saving) await db.deleteOne(Saving, { _id: saving.id });
    }
    app.status = d.prevStatus;
    app.flagAction = null;
    app.replacedByApplicationId = null;
    app.lastDecision = null;
    await app.save();
  } else {
    app.status = d.prevStatus;
    app.reviewOwnerUserId = d.prevOwnerUserId ?? null;
    app.reviewRequestedAt = d.prevReviewRequestedAt ? new Date(d.prevReviewRequestedAt) : null;
    app.lastDecision = null;
    await app.save();
  }
  return { app, undone: d.action };
}
