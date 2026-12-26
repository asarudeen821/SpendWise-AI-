import crypto from 'crypto';
import { primaryWebOrigin } from '../config/env';
import { conflict, notFound } from '../lib/errors';
import { runEngine } from './recommendationEngine';
import { formatInr } from '../lib/money';
import { sendMail } from '../lib/mailer';
import type { TenantDb } from '../lib/tenant';
import {
  App,
  Approval,
  ApprovalChainStep,
  Department,
  Employee,
  ImportBatch,
  Integration,
  Invite,
  Membership,
  Merchant,
  Saving,
  User,
  Vendor,
} from '../models';
import type { Role } from '../models/Membership';
import type { CreateInvitesInput, SaveProgressInput, UpdateMerchantInput } from '../validators/onboarding';
import { dashboardSummary } from './dashboard.service';
import { linkSubscriptions } from './applications/link';

export const serializeMerchant = (m: Merchant, role: Role) => ({
  id: m.id,
  slug: m.slug,
  name: m.name,
  logoUrl: m.logoUrl,
  industry: m.industry,
  employeeCount: m.employeeCount,
  fyStartMonth: m.fyStartMonth,
  currency: m.currency,
  brandColour: m.brandColour,
  timeZone: m.timeZone,
  country: m.country,
  role,
  onboarding: {
    step: m.onboardingStep,
    completed: m.onboardingCompletedAt !== null,
    completedAt: m.onboardingCompletedAt ? m.onboardingCompletedAt.toISOString() : null,
  },
});

async function load(db: TenantDb) {
  const merchant = await Merchant.findById(db.merchantId);
  if (!merchant) throw notFound('Company not found');
  return merchant;
}

export async function getMerchant(db: TenantDb, role: Role) {
  return serializeMerchant(await load(db), role);
}

export async function updateMerchant(db: TenantDb, role: Role, input: UpdateMerchantInput) {
  const merchant = await load(db);
  Object.assign(merchant, input);
  await merchant.save();
  return serializeMerchant(merchant, role);
}

export async function setLogo(db: TenantDb, role: Role, dataUrl: string) {
  const merchant = await load(db);
  merchant.logoUrl = dataUrl;
  await merchant.save();
  return serializeMerchant(merchant, role);
}

export async function removeLogo(db: TenantDb, role: Role) {
  const merchant = await load(db);
  merchant.logoUrl = null;
  await merchant.save();
  return serializeMerchant(merchant, role);
}

export async function completeOnboarding(db: TenantDb, role: Role) {
  const merchant = await load(db);
  if (!merchant.onboardingCompletedAt) {
    merchant.onboardingStep = 4;
    merchant.onboardingCompletedSteps = [1, 2, 3, 4];
    merchant.onboardingCompletedAt = new Date();
    await merchant.save();
  }
  return serializeMerchant(merchant, role);
}

// ---------------------------------------------------------------- setup progress

export const serializeProgress = (m: Merchant) => ({
  currentStep: m.onboardingStep,
  completed: [...new Set(m.onboardingCompletedSteps ?? [])].sort((a, b) => a - b),
  finishedAt: m.onboardingCompletedAt ? m.onboardingCompletedAt.toISOString() : null,
});

export type DataSource = 'SAMPLE' | 'IMPORT' | 'INTEGRATION';
export type ChecklistKey = 'company' | 'data' | 'team' | 'approvers' | 'first-idea';
export interface ChecklistItem { key: ChecklistKey; label: string; done: boolean; href: string }

const CHECKLIST: { key: ChecklistKey; label: string; href: string }[] = [
  { key: 'company', label: 'Add your company details', href: 'settings' },
  { key: 'data', label: 'Bring in your software data', href: 'integrations' },
  { key: 'team', label: 'Invite your team', href: 'people' },
  { key: 'approvers', label: 'Set who approves changes', href: 'settings?tab=approvals' },
  { key: 'first-idea', label: 'Send your first savings idea', href: 'savings-ideas' },
];

const SAMPLE_EMAIL_DOMAIN = '@sample-data.example';

async function setupFacts(db: TenantDb) {
  const [apps, connected, committed, sampleRow, invites, chainSteps, approvals] = await Promise.all([
    db.count(App),
    db.count(Integration, { status: 'CONNECTED' }),
    db.count(ImportBatch, { status: 'COMMITTED' }),
    db.findOne(Employee, { email: { $regex: '@sample-data\\.example$', $options: 'i' } }).select('_id').lean(),
    db.count(Invite, { status: { $ne: 'REVOKED' } }),
    db.count(ApprovalChainStep),
    db.count(Approval),
  ]);
  const dataSource: DataSource | null =
    connected > 0 ? 'INTEGRATION'
      : committed > 0 ? 'IMPORT'
        : sampleRow ? 'SAMPLE'
          : apps > 0 ? 'IMPORT'
            : null;
  return { dataSource, invitesSent: invites, hasChain: chainSteps > 0, hasApproval: approvals > 0 };
}

async function buildProgress(db: TenantDb, m: Merchant) {
  const facts = await setupFacts(db);
  const done: Record<ChecklistKey, boolean> = {
    company: Boolean(m.name?.trim()) && Boolean(m.logoUrl),
    data: facts.dataSource !== null,
    team: facts.invitesSent > 0,
    approvers: facts.hasChain,
    'first-idea': facts.hasApproval,
  };
  const checklist: ChecklistItem[] = CHECKLIST.map((c) => ({ ...c, done: done[c.key] }));
  return {
    ...serializeProgress(m),
    dataSource: facts.dataSource,
    invitesSent: facts.invitesSent,
    checklist,
  };
}

export async function getProgress(db: TenantDb) {
  return buildProgress(db, await load(db));
}

export async function skipOnboarding(db: TenantDb) {
  const merchant = await load(db);
  const alreadyFinished = merchant.onboardingCompletedAt !== null;
  if (!alreadyFinished) {
    merchant.onboardingCompletedAt = new Date();
    await merchant.save();
  }
  return { progress: await buildProgress(db, merchant), alreadyFinished };
}

export async function saveProgress(db: TenantDb, input: SaveProgressInput) {
  const merchant = await load(db);
  const completed = [...new Set([...(merchant.onboardingCompletedSteps ?? []), ...input.completed])].sort((a, b) => a - b);
  merchant.onboardingStep = Math.max(merchant.onboardingStep, input.currentStep);
  merchant.onboardingCompletedSteps = completed;
  await merchant.save();
  return buildProgress(db, merchant);
}

export async function finishProgress(db: TenantDb) {
  await completeOnboarding(db, 'OWNER');
  return buildProgress(db, await load(db));
}

// ---------------------------------------------------------------- sample data

const SAMPLE_DEPARTMENTS = ['Engineering', 'Sales', 'Marketing', 'Finance', 'HR', 'Operations'];
const SAMPLE_APPS: { app: string; vendor: string; category: string; cost: number; seats: number; used: number }[] = [
  { app: 'Slack', vendor: 'Slack Technologies', category: 'Collaboration', cost: 1_200_000, seats: 60, used: 41 },
  { app: 'Zoom', vendor: 'Zoom Video', category: 'Collaboration', cost: 540_000, seats: 60, used: 22 },
  { app: 'Salesforce', vendor: 'Salesforce', category: 'CRM', cost: 4_200_000, seats: 40, used: 36 },
  { app: 'HubSpot', vendor: 'HubSpot', category: 'CRM', cost: 1_100_000, seats: 25, used: 9 },
  { app: 'Jira', vendor: 'Atlassian', category: 'Engineering', cost: 860_000, seats: 35, used: 33 },
  { app: 'Confluence', vendor: 'Atlassian', category: 'Engineering', cost: 420_000, seats: 35, used: 20 },
  { app: 'GitHub', vendor: 'GitHub', category: 'Engineering', cost: 780_000, seats: 30, used: 29 },
  { app: 'Figma', vendor: 'Figma', category: 'Design', cost: 480_000, seats: 20, used: 11 },
  { app: 'Adobe Creative Cloud', vendor: 'Adobe', category: 'Design', cost: 960_000, seats: 15, used: 8 },
  { app: 'Asana', vendor: 'Asana', category: 'Collaboration', cost: 350_000, seats: 30, used: 12 },
  { app: 'Monday.com', vendor: 'Monday.com', category: 'Collaboration', cost: 310_000, seats: 25, used: 10 },
  { app: 'Zendesk', vendor: 'Zendesk', category: 'Support', cost: 640_000, seats: 18, used: 17 },
  { app: 'Okta', vendor: 'Okta', category: 'Security', cost: 520_000, seats: 60, used: 58 },
  { app: 'Datadog', vendor: 'Datadog', category: 'Analytics', cost: 1_450_000, seats: 20, used: 18 },
];

export async function seedSample(db: TenantDb) {
  if ((await db.count(App)) > 0) throw conflict('This company already has apps; sample data can only be added to an empty company');

  const departments = await db.insertMany(
    Department,
    SAMPLE_DEPARTMENTS.map((name) => ({ name })),
  );
  const people = Array.from({ length: 60 }, (_, i) => ({
    departmentId: departments[i % departments.length].id,
    name: `Sample Person ${i + 1}`,
    email: `sample.person${i + 1}${SAMPLE_EMAIL_DOMAIN}`,
  }));
  await db.insertMany(Employee, people);

  const vendorNames = [...new Set(SAMPLE_APPS.map((a) => a.vendor))];
  const vendors = await db.insertMany(
    Vendor,
    vendorNames.map((name) => ({
      name,
      category: SAMPLE_APPS.find((a) => a.vendor === name)!.category,
      annualSpend: SAMPLE_APPS.filter((a) => a.vendor === name).reduce((s, a) => s + a.cost, 0),
    })),
  );
  const vendorId = new Map(vendors.map((v) => [v.name, v.id]));
  const soon = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const apps = await db.insertMany(
    App,
    SAMPLE_APPS.map((a, i) => ({
      vendorId: vendorId.get(a.vendor)!,
      name: a.app,
      category: a.category,
      annualCost: a.cost,
      seatsPurchased: a.seats,
      seatsUsed: a.used,
      renewalDate: soon(30 + i * 20),
    })),
  );

  await linkSubscriptions(db);
  const byName = new Map(apps.map((a) => [a.name, a]));
  const savings: { appId: string; type: Saving['type']; title: string; amount: number }[] = SAMPLE_APPS.filter((a) => a.used / a.seats < 0.7).map((a) => {
    const unused = a.seats - a.used;
    return {
      appId: byName.get(a.app)!.id,
      type: 'UNUSED_SEATS' as const,
      title: `Remove ${unused} unused ${a.app} seats`,
      amount: Math.round((a.cost / a.seats) * unused),
    };
  });
  savings.push({
    appId: byName.get('Monday.com')!.id,
    type: 'DUPLICATE_APP',
    title: 'Consolidate Asana and Monday.com',
    amount: 310_000,
  });
  await db.insertMany(Saving, savings);
  await runEngine(db);

  return {
    added: apps.length + people.length + vendors.length,
    people: people.length,
    apps: apps.length,
    vendors: vendors.length,
    savingsIdeas: savings.length,
    savingsFound: savings.reduce((s, x) => s + x.amount, 0),
    savingsFoundFormatted: formatInr(savings.reduce((s, x) => s + x.amount, 0)),
  };
}

// ---------------------------------------------------------------- invites

const INVITE_TTL_MS = 7 * 86_400_000;
const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

export const serializeInvite = (i: Invite) => ({
  id: i.id,
  email: i.email,
  role: i.role,
  status: i.status,
  expiresAt: i.expiresAt.toISOString(),
  createdAt: i.createdAt.toISOString(),
});

export async function listInvites(db: TenantDb) {
  const rows = await db.find(Invite, { status: 'PENDING' }).sort({ createdAt: -1 });
  return { items: rows.map(serializeInvite) };
}

export const summariseInvites = (results: InviteResult[]) => ({
  sent: results.filter((r) => r.status !== 'ALREADY_MEMBER').map((r) => ({ email: r.email, role: r.role })),
  rejected: results.filter((r) => r.status === 'ALREADY_MEMBER').map((r) => ({ email: r.email, reason: 'Already part of this company' })),
});

export type InviteResult = { email: string; role: Role; status: 'INVITED' | 'RESENT' | 'ALREADY_MEMBER'; inviteId: string | null };

export async function createInvites(db: TenantDb, actor: { id: string; name: string }, input: CreateInvitesInput) {
  const merchant = await load(db);
  const emails = input.invites.map((i) => i.email.trim().toLowerCase());
  const users = await User.find({ email: { $in: emails } });
  const members = users.length
    ? await Membership.find({ merchantId: db.merchantId, userId: { $in: users.map((u) => u.id) } })
    : [];
  const memberEmails = new Set(users.filter((u) => members.some((m) => m.userId === u.id)).map((u) => u.email));
  const pending = new Map(
    (await db.find(Invite, { email: { $in: emails }, status: 'PENDING' })).map((i) => [i.email, i]),
  );

  const results: InviteResult[] = [];
  for (const { email: rawEmail, role } of input.invites) {
    const email = rawEmail.trim().toLowerCase();
    if (memberEmails.has(email)) {
      results.push({ email, role, status: 'ALREADY_MEMBER', inviteId: null });
      continue;
    }
    const token = crypto.randomBytes(32).toString('base64url');
    const fields = { role, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + INVITE_TTL_MS), invitedBy: actor.id };
    const existing = pending.get(email);
    const invite = existing
      ? (await Invite.findOneAndUpdate({ _id: existing.id, merchantId: db.merchantId }, { $set: fields }, { returnDocument: 'after' }))!
      : await db.create(Invite, { email, status: 'PENDING', ...fields });

    await sendMail({
      to: email,
      subject: `${actor.name} invited you to ${merchant.name} on SpendWise`,
      text:
        `${actor.name} invited you to join ${merchant.name} as ${role.toLowerCase().replace('_', ' ')}.\n\n` +
        `Accept the invite: ${primaryWebOrigin()}/invite/${token}\n\nThis link works for 7 days.`,
    });
    results.push({ email, role, status: existing ? 'RESENT' : 'INVITED', inviteId: invite.id });
  }
  return results;
}

// ---------------------------------------------------------------- results

export async function wizardResults(db: TenantDb) {
  const [summary, appCount, seatsAgg] = await Promise.all([
    dashboardSummary(db),
    db.count(App, { status: { $ne: 'RETIRED' } }),
    App.aggregate<{ total: number }>([
      { $match: { merchantId: db.merchantId, status: { $ne: 'RETIRED' } } },
      { $group: { _id: null, total: { $sum: '$seatsPurchased' } } },
    ]),
  ]);
  const waste = (key: string) => {
    const row = summary.waste.find((w) => w.key === key);
    return { count: row?.count ?? 0, savingsInr: Math.round(row?.amount ?? 0) };
  };
  const spend = summary.kpis.find((k) => k.key === 'spend')?.raw ?? 0;
  return {
    appsChecked: appCount,
    seatsChecked: Number(seatsAgg[0]?.total ?? 0),
    yearlySavingsInr: Math.round(summary.savingsStages.identified.amount),
    yearlySpendInr: Math.round(spend),
    changeCount: summary.savingsStages.identified.count,
    unusedSeats: waste('unused'),
    overlaps: waste('duplicate-tools'),
    leavers: waste('leavers'),
  };
}
