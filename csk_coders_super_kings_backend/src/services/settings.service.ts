import crypto from 'crypto';
import { primaryWebOrigin } from '../config/env';
import { writeAudit } from '../lib/audit';
import { AppError, forbidden, notFound, unprocessable, validation } from '../lib/errors';
import { logger } from '../lib/logger';
import { sendMail } from '../lib/mailer';
import { moneyOut } from '../lib/money';
import { notify } from '../lib/notify';
import { paginate } from '../lib/pagination';
import type { TenantDb } from '../lib/tenant';
import {
  AlertDelivery,
  AlertDigestItem,
  AlertRule,
  Anomaly,
  App,
  Application,
  Approval,
  ApprovalChainStep,
  ApprovalEvent,
  AppSeat,
  AssistantConversation,
  AssistantMessage,
  AuditLog,
  Connector,
  Contract,
  ContractExtractJob,
  ContractFile,
  ContractReminder,
  Department,
  DiscoveryEvent,
  Employee,
  ExecutionEvidence,
  ExecutionTask,
  ImportBatch,
  Integration,
  IntegrationOauthState,
  Invite,
  Invoice,
  Membership,
  Merchant,
  MetricSnapshot,
  PlatformImpersonation,
  Recommendation,
  RenewalDecision,
  RenewalQuote,
  RenewalReminder,
  Saving,
  ScheduledReport,
  SeatRequest,
  SpendRecord,
  Subscription,
  UnmatchedAccount,
  UsageDaily,
  UsageEvent,
  User,
  Vendor,
  VendorInvoice,
  Notification,
  NotificationPreference,
} from '../models';
import type { Role } from '../models/Membership';
import type { NotificationMode, RemovedMember } from '../models/Merchant';
import { serializeMerchant } from './onboarding.service';
import type {
  ApprovalChainInput,
  ApprovalStep,
  AuditExportQuery,
  AuditQuery,
  AuditType,
  ChangeRoleInput,
  CreateDepartmentInput,
  UpdateDepartmentInput,
  UpdateGeneralInput,
} from '../validators/settings';

export const RESTORE_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;
const INVITE_TTL_MS = 7 * DAY_MS;
const RESEND_COOLDOWN_MS = 60_000;
const EXPORT_MAX_ROWS = 10_000;

export type Actor = { id: string; role: Role; name: string };
type Changes = Record<string, { from: unknown; to: unknown }>;

async function loadMerchant(db: TenantDb) {
  const merchant = await Merchant.findById(db.merchantId);
  if (!merchant) throw notFound('Company not found');
  return merchant;
}

const roleWord = (role: Role) => role.toLowerCase().replace('_', ' ');

// ================================================================ general

export async function updateGeneral(db: TenantDb, role: Role, input: UpdateGeneralInput) {
  const merchant = await loadMerchant(db);
  const changes: Changes = {};
  for (const [key, to] of Object.entries(input) as [keyof UpdateGeneralInput, unknown][]) {
    const from = merchant.get(key);
    if (from !== to) changes[key] = { from: from ?? null, to: to ?? null };
  }
  if (Object.keys(changes).length) {
    Object.assign(merchant, input);
    await merchant.save();
  }
  return { merchant: serializeMerchant(merchant, role), changes };
}

// ================================================================ members

const serializeMember = (
  m: Membership,
  user: { name?: string | null; email?: string } | undefined,
  me: string,
) => ({
  id: m.id,
  kind: 'MEMBER' as const,
  userId: m.userId,
  name: user?.name ?? null,
  email: user?.email ?? '',
  role: m.role,
  status: 'ACTIVE' as const,
  lastActiveAt: m.lastOpenedAt ? m.lastOpenedAt.toISOString() : null,
  invitedAt: null,
  expiresAt: null,
  expired: false,
  isYou: m.userId === me,
});

const serializePendingInvite = (i: Invite, now = Date.now()) => ({
  id: i.id,
  kind: 'INVITE' as const,
  userId: null,
  name: null,
  email: i.email,
  role: i.role,
  status: 'INVITED' as const,
  lastActiveAt: null,
  invitedAt: i.updatedAt.toISOString(),
  expiresAt: i.expiresAt.toISOString(),
  expired: i.expiresAt.getTime() <= now,
  isYou: false,
});

export async function listMembers(db: TenantDb, me: string) {
  const [members, invites] = await Promise.all([
    Membership.find({ merchantId: db.merchantId }),
    db.find(Invite, { status: 'PENDING' }).sort({ updatedAt: -1 }),
  ]);
  const users = members.length
    ? await User.find({ _id: { $in: members.map((m) => m.userId) } }).select('_id name email').lean()
    : [];
  const userById = new Map(users.map((u) => [u._id, u]));

  const rank = (r: Role) => (r === 'OWNER' ? 0 : r === 'ADMIN' ? 1 : 2);
  const people = members
    .map((m) => serializeMember(m, userById.get(m.userId), me))
    .sort((a, b) => rank(a.role) - rank(b.role) || (a.name ?? a.email).localeCompare(b.name ?? b.email));
  return { items: [...people, ...invites.map((i) => serializePendingInvite(i))], nextCursor: null };
}

const lastOwnerError = () =>
  unprocessable('A company needs at least one owner. Make someone else an owner first.', 'LAST_OWNER');

export async function changeRole(db: TenantDb, actor: Actor, membershipId: string, input: ChangeRoleInput) {
  const rows = await Membership.find({ merchantId: db.merchantId });
  const target = rows.find((m) => m.id === membershipId);
  if (!target) throw notFound('Member not found');
  const to = input.role;
  const from = target.role;
  if ((to === 'OWNER' || from === 'OWNER') && actor.role !== 'OWNER') {
    throw forbidden('Only an owner can make or change an owner', 'OWNER_ONLY');
  }
  if (from === 'OWNER' && to !== 'OWNER' && rows.filter((m) => m.role === 'OWNER').length === 1) throw lastOwnerError();

  const user = await User.findById(target.userId).select('_id name email').lean();
  if (from !== to) {
    target.role = to;
    await target.save();
    if (target.userId !== actor.id) {
      const merchant = await loadMerchant(db);
      await notify(
        [target.userId],
        'member.role_changed',
        `Your role in ${merchant.name} changed`,
        `${actor.name} changed your role from ${roleWord(from)} to ${roleWord(to)}.`,
        '/settings',
      );
    }
  }
  return {
    member: serializeMember(target, user ?? undefined, actor.id),
    from,
    to,
    changed: from !== to,
  };
}

export async function removeMember(db: TenantDb, actor: Actor, membershipId: string) {
  const rows = await Membership.find({ merchantId: db.merchantId });
  const target = rows.find((m) => m.id === membershipId);
  if (!target) throw notFound('Member not found');
  if (target.userId === actor.id) {
    throw unprocessable('To remove yourself, leave the company from your profile.', 'USE_LEAVE');
  }
  if (target.role === 'OWNER' && actor.role !== 'OWNER') throw forbidden('Only an owner can remove an owner', 'OWNER_ONLY');
  if (target.role === 'OWNER' && rows.filter((m) => m.role === 'OWNER').length === 1) throw lastOwnerError();

  const user = await User.findById(target.userId).select('_id name email').lean();
  await Membership.deleteOne({ _id: target.id });
  await Promise.all([
    db.updateMany(Department, { headUserId: target.userId }, { $set: { headUserId: null } }),
    db.updateMany(App, { ownerUserId: target.userId }, { $set: { ownerUserId: null } }),
    User.updateOne({ _id: target.userId, lastMerchantId: db.merchantId }, { $set: { lastMerchantId: null } }),
  ]);
  return { role: target.role, email: user?.email ?? '', name: user?.name ?? null, userId: target.userId };
}

// ================================================================ invites (resend / cancel)

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

async function pendingInvite(db: TenantDb, id: string) {
  const invite = await db.findOne(Invite, { _id: id, status: 'PENDING' });
  if (!invite) throw notFound('Invite not found');
  return invite;
}

export async function resendInvite(db: TenantDb, actor: Actor, id: string) {
  const invite = await pendingInvite(db, id);
  if (Date.now() - invite.updatedAt.getTime() < RESEND_COOLDOWN_MS) {
    throw new AppError(429, 'RESENT_RECENTLY', 'This invite was just sent. Try again in a minute.');
  }
  const merchant = await loadMerchant(db);
  const fromExpiry = invite.expiresAt.toISOString();
  const token = crypto.randomBytes(32).toString('base64url');
  invite.tokenHash = hashToken(token);
  invite.expiresAt = new Date(Date.now() + INVITE_TTL_MS);
  invite.invitedBy = actor.id;
  await invite.save();
  await sendMail({
    to: invite.email,
    subject: `${actor.name} invited you to ${merchant.name} on SpendWise`,
    text:
      `${actor.name} invited you to join ${merchant.name} as ${roleWord(invite.role)}.\n\n` +
      `Accept the invite: ${primaryWebOrigin()}/invite/${token}\n\nThis link works for 7 days.`,
  });
  return { invite: serializePendingInvite(invite), fromExpiry };
}

export async function revokeInvite(db: TenantDb, id: string) {
  const invite = await pendingInvite(db, id);
  invite.status = 'REVOKED';
  await invite.save();
  return { id: invite.id, email: invite.email, role: invite.role };
}

// ================================================================ departments

async function departmentStats(db: TenantDb, ids: string[]) {
  if (ids.length === 0) return { people: new Map<string, number>(), spend: new Map<string, number>() };
  const [activeEmployees, allEmployees, seats, apps] = await Promise.all([
    db.find(Employee, { status: 'ACTIVE', departmentId: { $in: ids } }).select('departmentId').lean(),
    db.find(Employee, { departmentId: { $ne: null } }).select('_id departmentId').lean(),
    db.find(AppSeat).select('appId employeeId').lean(),
    db.find(App, { status: { $ne: 'RETIRED' } }).select('_id annualCost').lean(),
  ]);

  const people = new Map<string, number>();
  for (const e of activeEmployees) {
    if (e.departmentId) people.set(e.departmentId, (people.get(e.departmentId) ?? 0) + 1);
  }

  const empDept = new Map<string, string>();
  for (const e of allEmployees) {
    if (e.departmentId) empDept.set(e._id, e.departmentId);
  }

  const appCost = new Map(apps.map((a) => [a._id, Number(a.annualCost)]));
  const appTotalSeats = new Map<string, number>();
  const appDeptSeats = new Map<string, Map<string, number>>();
  for (const s of seats) {
    const dept = empDept.get(s.employeeId);
    appTotalSeats.set(s.appId, (appTotalSeats.get(s.appId) ?? 0) + 1);
    if (dept) {
      if (!appDeptSeats.has(s.appId)) appDeptSeats.set(s.appId, new Map());
      const m = appDeptSeats.get(s.appId)!;
      m.set(dept, (m.get(dept) ?? 0) + 1);
    }
  }

  const idSet = new Set(ids);
  const spend = new Map<string, number>();
  for (const [appId, total] of appTotalSeats) {
    const cost = appCost.get(appId);
    if (!cost || total <= 0) continue;
    const deptMap = appDeptSeats.get(appId);
    if (!deptMap) continue;
    for (const [deptId, count] of deptMap) {
      if (!idSet.has(deptId)) continue;
      spend.set(deptId, (spend.get(deptId) ?? 0) + (cost * count) / total);
    }
  }
  for (const [deptId, val] of spend) {
    spend.set(deptId, Math.round(val * 100) / 100);
  }

  return { people, spend };
}

const serializeDepartment = (
  d: Department,
  head: { _id: string; name: string; email: string } | undefined,
  stats: Awaited<ReturnType<typeof departmentStats>>,
) => ({
  id: d.id,
  name: d.name,
  costCentre: d.costCentre ?? null,
  headUserId: d.headUserId ?? null,
  head: d.headUserId ? { id: d.headUserId, name: head?.name ?? null, email: head?.email ?? '' } : null,
  people: stats.people.get(d.id) ?? 0,
  yearlySpend: moneyOut(stats.spend.get(d.id) ?? 0),
  createdAt: d.createdAt.toISOString(),
});

const encodeCursor = (createdAt: Date, id: string) =>
  Buffer.from(JSON.stringify([new Date(createdAt).toISOString(), id])).toString('base64url');

function decodeCursor(cursor: string) {
  try {
    const [iso, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    const createdAt = new Date(iso);
    if (Number.isNaN(createdAt.getTime()) || typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error();
    return { createdAt, id };
  } catch {
    throw validation({ cursor: 'Invalid cursor' });
  }
}

export async function listDepartments(db: TenantDb, q: { limit: number; cursor?: string }) {
  const filter: Record<string, unknown> = {};
  if (q.cursor) {
    const c = decodeCursor(q.cursor);
    filter.$or = [{ createdAt: { $lt: c.createdAt } }, { createdAt: c.createdAt, _id: { $lt: c.id } }];
  }
  const rows = await db.find(Department, filter).sort({ createdAt: -1, _id: -1 }).limit(q.limit + 1);
  const hasMore = rows.length > q.limit;
  const page = hasMore ? rows.slice(0, q.limit) : rows;
  const last = page[page.length - 1];

  const headIds = [...new Set(page.map((d) => d.headUserId).filter((x): x is string => !!x))];
  const [heads, stats] = await Promise.all([
    headIds.length ? User.find({ _id: { $in: headIds } }).select('_id name email').lean() : Promise.resolve([]),
    departmentStats(db, page.map((d) => d.id)),
  ]);
  const headById = new Map(heads.map((u) => [u._id, u]));

  return {
    items: page.map((d) => serializeDepartment(d, d.headUserId ? headById.get(d.headUserId) : undefined, stats)),
    nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
  };
}

async function serializeOne(db: TenantDb, d: Department) {
  const [head, stats] = await Promise.all([
    d.headUserId ? User.findById(d.headUserId).select('_id name email').lean() : Promise.resolve(null),
    departmentStats(db, [d.id]),
  ]);
  return serializeDepartment(d, head ?? undefined, stats);
}

const taken = (fields: Record<string, string>) => new AppError(409, 'CONFLICT', Object.values(fields)[0], fields);

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function checkDepartment(
  db: TenantDb,
  input: { name?: string; costCentre?: string | null; headUserId?: string | null },
  exceptId?: string,
) {
  const baseFilter = exceptId ? { _id: { $ne: exceptId } } : {};
  if (input.name !== undefined) {
    const clash = await db.findOne(Department, { ...baseFilter, name: new RegExp(`^${escapeRegex(input.name)}$`, 'i') }).lean();
    if (clash) throw taken({ name: 'A department with this name already exists' });
  }
  if (input.costCentre) {
    const clash = await db.findOne(Department, { ...baseFilter, costCentre: new RegExp(`^${escapeRegex(input.costCentre)}$`, 'i') }).lean();
    if (clash) throw taken({ costCentre: `${clash.name} already uses this cost centre` });
  }
  if (input.headUserId) {
    const member = await Membership.findOne({ merchantId: db.merchantId, userId: input.headUserId }).lean();
    if (!member) throw validation({ headUserId: 'Choose a member of this company' });
  }
}

async function guardUnique<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (e: unknown) {
    if ((e as { code?: number })?.code === 11000) {
      const msg = (e as Error).message ?? '';
      const costCentre = /costCentre|cost_centre/i.test(msg);
      throw taken(
        costCentre
          ? { costCentre: 'Another department already uses this cost centre' }
          : { name: 'A department with this name already exists' },
      );
    }
    throw e;
  }
}

export async function createDepartment(db: TenantDb, input: CreateDepartmentInput) {
  await checkDepartment(db, input);
  const dept = await guardUnique(() =>
    db.create(Department, {
      name: input.name,
      costCentre: input.costCentre ?? null,
      headUserId: input.headUserId ?? null,
    }),
  );
  return serializeOne(db, dept);
}

export async function updateDepartment(db: TenantDb, id: string, input: UpdateDepartmentInput) {
  const d = await db.findById(Department, id);
  if (!d) throw notFound('Department not found');

  const now = { name: d.name, costCentre: d.costCentre ?? null, headUserId: d.headUserId ?? null };
  const changes: Changes = {};
  for (const key of ['name', 'costCentre', 'headUserId'] as const) {
    if (input[key] !== undefined && input[key] !== now[key]) changes[key] = { from: now[key], to: input[key] };
  }
  const keys = Object.keys(changes) as ('name' | 'costCentre' | 'headUserId')[];
  if (keys.length) {
    const values = Object.fromEntries(keys.map((k) => [k, changes[k].to]));
    await checkDepartment(db, values, d.id);
    Object.assign(d, values);
    await guardUnique(() => d.save());
  }
  return { department: await serializeOne(db, d), changes };
}

export async function deleteDepartment(db: TenantDb, id: string) {
  const d = await db.findById(Department, id);
  if (!d) throw notFound('Department not found');
  await db.deleteOne(Department, { _id: id });
  await Promise.all([
    db.updateMany(Employee, { departmentId: id }, { $set: { departmentId: null } }),
    db.updateMany(Employee, { previousDepartmentId: id }, { $set: { previousDepartmentId: null } }),
    db.updateMany(Subscription, { departmentId: id }, { $set: { departmentId: null } }),
  ]);
  return { name: d.name, costCentre: d.costCentre ?? null, headUserId: d.headUserId ?? null };
}

// ================================================================ approval chain

export async function getApprovalChain(db: TenantDb) {
  const merchant = await loadMerchant(db);
  return { steps: merchant.approvalChain };
}

export async function saveApprovalChain(db: TenantDb, input: ApprovalChainInput) {
  if (!input.steps.some((s) => s.on)) {
    throw unprocessable('Keep at least one approval step on', 'CHAIN_EMPTY');
  }
  const merchant = await loadMerchant(db);
  const from = merchant.approvalChain.map((s) => ({ role: s.role, on: s.on }));
  const to: ApprovalStep[] = input.steps.map((s) => ({ role: s.role, on: s.on }));
  const changed = JSON.stringify(from) !== JSON.stringify(to);
  if (changed) {
    await Merchant.updateOne({ _id: db.merchantId }, { $set: { approvalChain: to } });
  }
  return { steps: to, from, changed };
}

// ================================================================ notification policy

export async function getNotificationPolicy(db: TenantDb) {
  const merchant = await loadMerchant(db);
  return { mode: merchant.notificationMode };
}

export async function saveNotificationPolicy(db: TenantDb, mode: NotificationMode) {
  const merchant = await loadMerchant(db);
  const from = merchant.notificationMode;
  if (from !== mode) {
    await Merchant.updateOne({ _id: db.merchantId }, { $set: { notificationMode: mode } });
  }
  return { mode, from, changed: from !== mode };
}

// ================================================================ audit log

const TYPE_PATTERNS: Record<Exclude<AuditType, 'OTHER'>, string[]> = {
  APPROVAL: ['saving.approve', 'saving.reject', 'approval.%'],
  EXECUTION: ['saving.implement', 'execution.%'],
  SETTINGS: [
    'merchant.%', 'member.%', 'membership.%', 'invite.%', 'department.%', 'approval_chain.%', 'notification_policy.%',
    'integration.%',
  ],
  SIGN_IN: ['auth.sign_in', 'auth.sign_out%', 'auth.new_device'],
};
const likeToRegex = (p: string) => new RegExp(`^${p.replace(/[.]/g, '\\.').replace(/%/g, '.*')}$`);

export function auditTypeOf(action: string): AuditType {
  for (const [type, patterns] of Object.entries(TYPE_PATTERNS) as [AuditType, string[]][]) {
    if (patterns.some((p) => likeToRegex(p).test(action))) return type;
  }
  return 'OTHER';
}

function auditWhere(db: TenantDb, q: { type?: AuditType; from?: Date; to?: Date }) {
  const filter: Record<string, unknown> = { merchantId: db.merchantId };
  if (q.type === 'OTHER') {
    filter.action = { $nin: Object.values(TYPE_PATTERNS).flat().map(likeToRegex) };
  } else if (q.type) {
    filter.action = { $in: TYPE_PATTERNS[q.type].map(likeToRegex) };
  }
  if (q.from || q.to) {
    const createdAt: Record<string, Date> = {};
    if (q.from) createdAt.$gte = q.from;
    if (q.to) createdAt.$lte = q.to;
    filter.createdAt = createdAt;
  }
  return filter;
}

const serializeAudit = (
  a: AuditLog,
  actor: { _id: string; name: string; email: string } | undefined,
) => {
  const meta = (a.meta ?? {}) as Record<string, unknown>;
  return {
    id: a.id,
    at: a.createdAt.toISOString(),
    type: auditTypeOf(a.action),
    action: a.action,
    who: actor ? { id: actor._id, name: actor.name, email: actor.email } : null,
    what: a.summary,
    item: typeof meta.item === 'string' ? meta.item : null,
    entityType: a.entityType,
    entityId: a.entityId,
    changes: (meta.changes as Changes | undefined) ?? null,
  };
};

async function loadActors(rows: AuditLog[]) {
  const actorIds = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))];
  if (actorIds.length === 0) return new Map<string, { _id: string; name: string; email: string }>();
  const users = await User.find({ _id: { $in: actorIds } }).select('_id name email').lean();
  return new Map(users.map((u) => [u._id, u]));
}

export async function listAudit(db: TenantDb, q: AuditQuery) {
  const { rows, nextCursor } = await paginate(AuditLog, {
    where: auditWhere(db, q),
    limit: q.limit,
    cursor: q.cursor,
  });
  const actors = await loadActors(rows);
  return { items: rows.map((r) => serializeAudit(r, r.actorId ? actors.get(r.actorId) : undefined)), nextCursor };
}

const TYPE_LABEL: Record<AuditType, string> = {
  APPROVAL: 'Approval',
  EXECUTION: 'Execution',
  SETTINGS: 'Settings',
  SIGN_IN: 'Sign-in',
  OTHER: 'Other',
};

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (value: string | number | null | undefined) => {
    let s = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export async function exportAudit(db: TenantDb, q: AuditExportQuery) {
  const rows = await AuditLog.find(auditWhere(db, q)).sort({ createdAt: -1, _id: -1 }).limit(EXPORT_MAX_ROWS);
  const actors = await loadActors(rows);
  const lines = rows.map((r) => {
    const e = serializeAudit(r, r.actorId ? actors.get(r.actorId) : undefined);
    const changes = e.changes
      ? Object.entries(e.changes).map(([k, v]) => `${k}: ${JSON.stringify(v.from)} -> ${JSON.stringify(v.to)}`).join('; ')
      : '';
    return [e.at, e.who?.name ?? (e.who ? '' : 'System'), e.who?.email ?? '', TYPE_LABEL[e.type], e.action, e.what, e.item ?? '', changes];
  });
  return toCsv([['When (UTC)', 'Who', 'Email', 'Type', 'Action', 'What', 'Item', 'Changes'], ...lines]);
}

// ================================================================ danger zone

export async function removeMerchant(db: TenantDb, confirmName: string) {
  const merchant = await loadMerchant(db);
  if (confirmName !== merchant.name) {
    throw unprocessable('Type the company name exactly as shown to confirm', 'NAME_MISMATCH');
  }
  const members = await Membership.find({ merchantId: db.merchantId });
  const kept: RemovedMember[] = members.map((m) => ({
    userId: m.userId,
    role: m.role,
    lastOpenedAt: m.lastOpenedAt ? m.lastOpenedAt.toISOString() : null,
  }));
  const deletedAt = new Date();
  await Merchant.updateOne(
    { _id: db.merchantId },
    { $set: { deletedAt, removedMembers: kept } },
  );
  await Promise.all([
    Membership.deleteMany({ merchantId: db.merchantId }),
    db.updateMany(Invite, { status: 'PENDING' }, { $set: { status: 'REVOKED' } }),
    User.updateMany({ lastMerchantId: db.merchantId }, { $set: { lastMerchantId: null } }),
  ]);
  return {
    merchant,
    deletedAt,
    memberCount: kept.length,
    restoreUntil: new Date(deletedAt.getTime() + RESTORE_WINDOW_DAYS * DAY_MS),
  };
}

export async function restoreMerchant(id: string, now = new Date()) {
  const merchant = await Merchant.findById(id);
  if (!merchant) throw notFound('Company not found');
  if (!merchant.deletedAt) throw unprocessable('This company has not been removed', 'NOT_REMOVED');
  const removedAt = new Date(merchant.deletedAt);
  if (now.getTime() - removedAt.getTime() > RESTORE_WINDOW_DAYS * DAY_MS) {
    throw unprocessable('The 30-day restore window has passed', 'RESTORE_EXPIRED');
  }
  const kept = merchant.removedMembers ?? [];
  const alive = new Set(
    (await User.find({ _id: { $in: kept.map((k) => k.userId) } }).select('_id').lean()).map((u) => u._id),
  );
  const back = kept.filter((k) => alive.has(k.userId));
  if (back.length) {
    try {
      await Membership.insertMany(
        back.map((k) => ({
          userId: k.userId,
          merchantId: id,
          role: k.role,
          lastOpenedAt: k.lastOpenedAt ? new Date(k.lastOpenedAt) : null,
        })),
        { ordered: false },
      );
    } catch (err: unknown) {
      if ((err as { code?: number })?.code !== 11000) throw err;
    }
  }
  await Merchant.updateOne({ _id: id }, { $set: { deletedAt: null, removedMembers: null } });
  return { id: merchant.id, name: merchant.name, slug: merchant.slug, removedAt, members: back.length };
}

/** Deletes all tenant data for one or more companies. */
export async function deleteMerchantsCascade(merchantIds: string[], opts: { preserveAudit?: boolean } = {}) {
  if (merchantIds.length === 0) return;
  const f = { merchantId: { $in: merchantIds } };
  await Promise.all([
    AlertDelivery.deleteMany(f),
    AlertDigestItem.deleteMany(f),
    AlertRule.deleteMany(f),
    Anomaly.deleteMany(f),
    App.deleteMany(f),
    Application.deleteMany(f),
    Approval.deleteMany(f),
    ApprovalChainStep.deleteMany(f),
    ApprovalEvent.deleteMany(f),
    AppSeat.deleteMany(f),
    AssistantConversation.deleteMany(f),
    AssistantMessage.deleteMany(f),
    Connector.deleteMany(f),
    Contract.deleteMany(f),
    ContractExtractJob.deleteMany(f),
    ContractFile.deleteMany(f),
    ContractReminder.deleteMany(f),
    Department.deleteMany(f),
    DiscoveryEvent.deleteMany(f),
    Employee.deleteMany(f),
    ExecutionEvidence.deleteMany(f),
    ExecutionTask.deleteMany(f),
    ImportBatch.deleteMany(f),
    Integration.deleteMany(f),
    IntegrationOauthState.deleteMany(f),
    Invite.deleteMany(f),
    Invoice.deleteMany(f),
    Membership.deleteMany(f),
    MetricSnapshot.deleteMany(f),
    Notification.deleteMany(f),
    NotificationPreference.deleteMany(f),
    PlatformImpersonation.deleteMany(f),
    Recommendation.deleteMany(f),
    RenewalDecision.deleteMany(f),
    RenewalQuote.deleteMany(f),
    RenewalReminder.deleteMany(f),
    Saving.deleteMany(f),
    ScheduledReport.deleteMany(f),
    SeatRequest.deleteMany(f),
    SpendRecord.deleteMany(f),
    Subscription.deleteMany(f),
    UnmatchedAccount.deleteMany(f),
    UsageDaily.deleteMany(f),
    UsageEvent.deleteMany(f),
    Vendor.deleteMany(f),
    VendorInvoice.deleteMany(f),
    opts.preserveAudit ? AuditLog.updateMany(f, { $set: { merchantId: null } }) : AuditLog.deleteMany(f),
    User.updateMany({ lastMerchantId: { $in: merchantIds } }, { $set: { lastMerchantId: null } }),
  ]);
  await Merchant.deleteMany({ _id: { $in: merchantIds } });
}

export async function purgeRemovedCompanies(now = new Date()) {
  const cutoff = new Date(now.getTime() - RESTORE_WINDOW_DAYS * DAY_MS);
  const due = await Merchant.find({ deletedAt: { $ne: null, $lte: cutoff } }).sort({ deletedAt: 1 });
  const purged: string[] = [];
  for (const row of due) {
    try {
      const fresh = await Merchant.findById(row.id);
      if (!fresh || !fresh.deletedAt || fresh.deletedAt > cutoff) continue;
      await writeAudit(
        { merchantId: null, actorId: null, requestId: null },
        'merchant.purge',
        'Merchant',
        fresh.id,
        `Permanently deleted company ${fresh.slug}`,
        { item: fresh.name, slug: fresh.slug, removedAt: fresh.deletedAt.toISOString() },
      );
      await deleteMerchantsCascade([fresh.id], { preserveAudit: true });
      purged.push(fresh.id);
    } catch (err) {
      logger.error({ err: (err as Error).message, merchantId: row.id }, 'purge of a removed company failed');
    }
  }
  if (purged.length) logger.info({ count: purged.length }, 'purged removed companies');
  return purged;
}

const PURGE_EVERY_MS = 6 * 60 * 60 * 1000;

export function startPurgeSchedule() {
  const run = () => void purgeRemovedCompanies().catch((err) => logger.error({ err: err.message }, 'purge job failed'));
  const first = setTimeout(run, 60_000);
  const timer = setInterval(run, PURGE_EVERY_MS);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
