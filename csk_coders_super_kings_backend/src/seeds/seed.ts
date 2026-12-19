import 'dotenv/config';
import crypto from 'crypto';
import { hashPassword } from '../lib/auth';
import { encryptSecret } from '../lib/crypto';
import { withTenant, type TenantDb } from '../lib/tenant';
import {
  App,
  AppSeat,
  Approval,
  ApprovalChainStep,
  connectDb,
  Connector,
  disconnectDb,
  Employee,
  Invite,
  Membership,
  Merchant,
  resetSequence,
  SeatRequest,
  User,
} from '../models';
import type { Role } from '../models/Membership';
import { deleteMerchantsCascade } from '../services/settings.service';
import { refreshUsageViews } from '../services/usage/refresh.service';
import { ACME_SHADOW, NOVA_SHADOW, seedApplications } from './applications';
import { acmeSpec, seedCompany } from './company';
import { seedContractReader } from './contractReader';
import { seedExecution } from './execution';
import { seedIdeas } from './ideas';
import { seedIntegrations } from './integrations';
import { seedNotifications } from './notifications';
import { addPeopleDemoData, finishBoardUsage } from './people';
import { acmeIdeas, novaIdeas } from './recommendations';
import { addRenewalsBoardData, addRenewalsData } from './renewals';
import { seedReports } from './reports';
import { seedUsage } from './usage';

const PASSWORD = 'Demo@1234';
const DAY = 24 * 3600 * 1000;

const USERS: { email: string; name: string; platform?: boolean }[] = [
  { email: 'dev@consultant.app', name: 'Dev Consultant' },
  { email: 'kavya@acme.example', name: 'Kavya (Finance)' },
  { email: 'priya@acme.example', name: 'Priya (Procurement)' },
  { email: 'meera@acme.example', name: 'Meera (App owner)' },
  { email: 'platform@spendwise.example', name: 'Platform Admin', platform: true },
  { email: 'arun@zenith.example', name: 'Arun (Zenith owner)' },
];

/** Seats idle for 90+ days per app, for "Are we paying for licences nobody uses?". */
const IDLE_SEATS: Record<string, number> = { 'Zoom Business': 150, 'Miro Business': 60, 'DocuSign Business': 25 };

/**
 * Data Ask SpendWise talks about, added on top of the company seed: seats idle for 90+ days,
 * leaving dates for people who left, and the connectors whose last sync the answers quote.
 */
async function addAssistantDemoData(db: TenantDb, now: number) {
  const [apps, activeEmps] = await Promise.all([
    App.find(db.scope({ name: { $in: Object.keys(IDLE_SEATS) } })).select('name'),
    Employee.find(db.scope({ status: 'ACTIVE' })).select('_id'),
  ]);
  const activeSet = new Set(activeEmps.map((e) => e.id));

  for (const [appName, count] of Object.entries(IDLE_SEATS)) {
    const app = apps.find((a) => a.name === appName);
    if (!app) continue;
    const seats = await AppSeat.find(db.scope({ appId: app.id })).sort({ _id: 1 }).select('employeeId');
    const ops = [];
    let n = 0;
    for (const s of seats) {
      if (!activeSet.has(s.employeeId)) continue;
      n += 1;
      if (n > count) break;
      const lastActiveAt = n % 5 === 0 ? null : new Date(now - (91 + ((n * 11) % 120)) * DAY);
      ops.push({ updateOne: { filter: { _id: s.id }, update: { $set: { lastActiveAt } } } });
    }
    if (ops.length) await AppSeat.bulkWrite(ops);
  }

  const connectors = [
    { provider: 'google-workspace', status: 'CONNECTED' as const, lastSyncAt: new Date(now - 2 * 3600 * 1000) },
    { provider: 'microsoft-365', status: 'CONNECTED' as const, lastSyncAt: new Date(now - 2 * 3600 * 1000) },
    { provider: 'finance', status: 'CONNECTED' as const, lastSyncAt: new Date(now - 2 * 3600 * 1000) },
    { provider: 'hr', status: 'ERROR' as const, lastSyncAt: new Date(now - 3 * DAY) },
  ];
  for (const c of connectors) {
    const sealed = encryptSecret(`demo-${c.provider}-token`);
    await db.create(Connector, {
      ...c, tokenCiphertext: sealed.ciphertext, tokenIv: sealed.iv, tokenAuthTag: sealed.authTag,
    });
  }
}

/** People waiting for a seat (the Licences screen's "People waiting" column); added on top of the company seed. */
const WAITING: Record<string, number> = { 'Sales Cloud': 4, Jira: 2, 'Figma Organization': 6 };

async function addLicenceDemoData(db: TenantDb, now: number) {
  const [apps, activeEmps, allSeats] = await Promise.all([
    App.find(db.scope({ name: { $in: Object.keys(WAITING) } })).select('name'),
    Employee.find(db.scope({ status: 'ACTIVE' })).sort({ email: 1 }).select('_id'),
    AppSeat.find(db.scope({})).select('appId employeeId'),
  ]);
  const seatedByApp = new Map<string, Set<string>>();
  for (const s of allSeats) {
    if (!seatedByApp.has(s.appId)) seatedByApp.set(s.appId, new Set());
    seatedByApp.get(s.appId)!.add(s.employeeId);
  }

  const toInsert: Record<string, unknown>[] = [];
  for (const [appName, count] of Object.entries(WAITING)) {
    const app = apps.find((a) => a.name === appName);
    if (!app) continue;
    const seated = seatedByApp.get(app.id) ?? new Set<string>();
    let n = 0;
    for (const e of activeEmps) {
      if (seated.has(e.id)) continue;
      n += 1;
      toInsert.push({
        appId: app.id,
        employeeId: e.id,
        status: 'OPEN',
        createdAt: new Date(now - n * DAY),
        updatedAt: new Date(now),
      });
      if (n >= count) break;
    }
  }
  if (toInsert.length) await db.insertMany(SeatRequest, toInsert);
}

async function main() {
  await connectDb();
  const reset = process.argv.includes('--reset');
  const slugs = ['acme', 'nova', 'zenith'];

  if (reset) {
    const existingMerchants = await Merchant.find({ slug: { $in: slugs } }).select('_id');
    if (existingMerchants.length) {
      await deleteMerchantsCascade(existingMerchants.map((m) => m.id));
    }
    await User.deleteMany({ email: { $in: USERS.map((u) => u.email) } });
    await resetSequence('approval_number_seq', 1001);
    await resetSequence('execution_number_seq', 1001);
  }
  if (await Merchant.countDocuments({ slug: { $in: slugs } })) {
    console.log('Already seeded (run with --reset to rebuild).');
    return;
  }

  const passwordHash = await hashPassword(PASSWORD);
  const users: Record<string, User> = {};
  for (const u of USERS) {
    users[u.email] = await User.create({
      email: u.email, name: u.name, passwordHash, isPlatformAdmin: u.platform ?? false,
    });
  }
  // Staff console: Acme pays (GROWTH); Nova is 10 days old on FREE, so it shows as TRIAL; Zenith is paused.
  const acme = await Merchant.create({ name: 'Acme Corp', slug: 'acme', plan: 'GROWTH' });
  const nova = await Merchant.create({ name: 'Nova Retail', slug: 'nova' });
  const zenith = await Merchant.create({ name: 'Zenith Labs', slug: 'zenith', plan: 'STARTER', paused: true });
  await Merchant.collection.updateOne({ _id: nova.id } as never, { $set: { createdAt: new Date(Date.now() - 10 * DAY) } });

  const link = (email: string, merchant: Merchant, role: Role) =>
    Membership.create({ userId: users[email].id, merchantId: merchant.id, role });
  await Promise.all([
    link('dev@consultant.app', acme, 'ADMIN'),
    link('dev@consultant.app', nova, 'ADMIN'),
    link('kavya@acme.example', acme, 'FINANCE'),
    link('priya@acme.example', acme, 'PROCUREMENT'),
    link('meera@acme.example', acme, 'APP_OWNER'),
    link('arun@zenith.example', zenith, 'OWNER'),
  ]);

  const now = Date.now();
  const acmeStats = await withTenant(acme.id, (db) =>
    // 41 vendors; the biggest 8 match the Vendors design board.
    seedCompany(db, acmeSpec(users['meera@acme.example'].id), now),
  );
  await withTenant(acme.id, (db) => addAssistantDemoData(db, now));
  await withTenant(acme.id, (db) => addLicenceDemoData(db, now));
  // People: managers, moves, aliases, 120 leaver seats and the design board's five people
  await withTenant(acme.id, (db) => addPeopleDemoData(db, { board: true, leaverSeats: 120 }));

  const novaStats = await withTenant(nova.id, (db) =>
    seedCompany(db, {
      slug: 'nova', people: 320, apps: 24, vendors: 12, seats: 300, usedPct: 0.78,
      spend: 3_820_000, // ₹38.2 L
      savings: [{ amount: 250_000 }, { amount: 170_000 }],
    }, now),
  );
  // A name only Nova has, to show that Ask SpendWise in Acme never sees it
  await withTenant(nova.id, async (db) => {
    const topApp = await App.findOne(db.scope({})).sort({ annualCost: -1 });
    if (topApp) await db.updateOne(App, { _id: topApp.id }, { $set: { name: 'Nova Secret App' } });
  });

  await withTenant(nova.id, (db) => addPeopleDemoData(db, { moved: 3 }));

  // Applications: one per subscription, plus apps found on sign-ins, cards and expense claims.
  const acmeApps = await withTenant(acme.id, (db) =>
    seedApplications(db, {
      slug: 'acme', now, shadow: ACME_SHADOW,
      extraEmails: ['kavya@acme.example', 'priya@acme.example', 'meera@acme.example'],
    }),
  );
  const novaApps = await withTenant(nova.id, (db) => seedApplications(db, { slug: 'nova', now, shadow: NOVA_SHADOW }));

  // The savings ideas listed on the Savings ideas screen
  await seedIdeas(acme.id, acmeIdeas());
  await seedIdeas(nova.id, novaIdeas());
  // A few connected systems on the Integrations screen (one needs attention)
  await seedIntegrations(acme.id);

  // Usage history for Usage analytics, then rebuild usage_daily
  const acmeUsage = await withTenant(acme.id, (db) => seedUsage(db));
  const novaUsage = await withTenant(nova.id, (db) => seedUsage(db));
  await withTenant(acme.id, (db) => finishBoardUsage(db));
  await refreshUsageViews();

  // Pending approvals so the company chooser shows counts
  await withTenant(acme.id, (db) =>
    Promise.all([
      db.create(Approval, { title: 'Renew Salesforce (3 yr)', amount: 4_200_000, currentStep: 'FINANCE', currentStepRole: 'FINANCE' }),
      db.create(Approval, { title: 'Reclaim 120 idle Zoom seats', amount: 310_000, currentStep: 'FINANCE', currentStepRole: 'FINANCE' }),
      db.create(Approval, { title: 'Consolidate Asana and Monday.com', amount: 900_000, currentStep: 'PROCUREMENT', currentStepRole: 'PROCUREMENT' }),
      db.create(Approval, { title: 'Downgrade Adobe plan', amount: 500_000, currentStep: 'APP_OWNER', currentStepName: 'Meera (App owner)' }),
      // Waiting on an admin, so Dev sees 3 in the sidebar
      db.create(Approval, { title: 'Add 40 Figma seats for Design', amount: 380_000, currentStep: 'FINANCE', currentStepRole: 'ADMIN' }),
      db.create(Approval, { title: 'New vendor: Postman Enterprise', amount: 620_000, currentStep: 'FINANCE', currentStepRole: 'ADMIN' }),
      db.create(Approval, { title: 'Cancel 3 unused Zoom add-ons', amount: 90_000, currentStep: 'FINANCE', currentStepRole: 'ADMIN' }),
    ]),
  );
  await withTenant(nova.id, (db) =>
    db.create(Approval, { title: 'Renew Shopify Plus', amount: 640_000, currentStepRole: 'ADMIN' }),
  );

  // The Execution screen: 7 approved changes (₹11.1 L), ₹5.7 L changed at the vendor, ₹4.8 L realised
  await seedExecution(acme.id);

  // Reports & alerts: pilot history, anomalies, scheduled reports
  await seedReports(acme.id);
  await seedReports(nova.id, { demo: false });

  // Renewals, last: renames three apps to the board's names
  await withTenant(acme.id, (db) => addRenewalsBoardData(db, { id: users['dev@consultant.app'].id, role: 'ADMIN' }));
  await withTenant(nova.id, (db) => addRenewalsData(db));

  // Onboarding / Getting started
  const LOGO = 'data:image/svg+xml;base64,' + Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#4338CA"/>' +
    '<text x="32" y="43" font-family="Arial" font-size="30" font-weight="700" fill="#fff" text-anchor="middle">A</text></svg>',
  ).toString('base64');
  await Merchant.updateOne(
    { _id: acme.id },
    { $set: { logoUrl: LOGO, onboardingStep: 4, onboardingCompletedSteps: [1, 2, 3, 4], onboardingCompletedAt: new Date(now - 30 * DAY) } },
  );
  await withTenant(acme.id, (db) =>
    Promise.all([
      db.create(Invite, {
        email: 'arjun@acme.example', role: 'VIEWER', status: 'PENDING', invitedBy: users['dev@consultant.app'].id,
        tokenHash: crypto.createHash('sha256').update(crypto.randomBytes(32)).digest('hex'), expiresAt: new Date(now + 7 * DAY),
      }),
      db.create(ApprovalChainStep, { step: 'APP_OWNER', enabled: true }),
      db.create(ApprovalChainStep, { step: 'FINANCE', enabled: true }),
      db.create(ApprovalChainStep, { step: 'PROCUREMENT', enabled: true }),
    ]),
  );
  await Merchant.updateOne(
    { _id: nova.id },
    { $set: { onboardingStep: 2, onboardingCompletedSteps: [1], onboardingCompletedAt: new Date(now - 2 * DAY) } },
  );

  // The Notifications screen: the board's eight, for the admin
  await withTenant(acme.id, (db) => seedNotifications(db, users['dev@consultant.app'].id));
  // Read a contract with AI: three recent readings for Acme
  await seedContractReader(acme.id, users['dev@consultant.app'].id);

  console.log('Acme', acmeStats, acmeApps);
  console.log('Nova', novaStats, novaApps);
  console.log('Usage events', { acme: acmeUsage, nova: novaUsage });
  console.log(`Users: ${USERS.map((u) => u.email).join(', ')} / password ${PASSWORD}`);
}

main()
  .catch((e) => { console.error('Seed failed:', e.message ?? e); process.exitCode = 1; })
  .finally(() => disconnectDb());
