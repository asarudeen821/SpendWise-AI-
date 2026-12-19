import 'dotenv/config';
import { nextRun } from '../lib/cron';
import { withTenant, type TenantDb } from '../lib/tenant';
import {
  App,
  connectDb,
  Department,
  disconnectDb,
  Employee,
  Merchant,
  MetricSnapshot,
  RenewalQuote,
  ScheduledReport,
  SpendRecord,
  User,
  VendorInvoice,
} from '../models';
import { SNAPSHOT_KEYS } from '../models/MetricSnapshot';
import { ensureRules } from '../services/reports/alerts';
import { detectAnomalies } from '../services/reports/anomalies';
import { measure, writeSnapshots, type Measured, type Values } from '../services/reports/snapshots';

const DAY = 86_400_000;
/** The pilot started this many days before the seed runs (the board compares 1 Sep with 30 Nov 2026). */
const PILOT_STARTED_DAYS_AGO = 95;
const HISTORY_WEEKS = 26;
export const PILOT_TEAMS = ['Design', 'Sales', 'IT'];

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const monthStart = (now: number, back = 0) => {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1)).toISOString().slice(0, 10);
};

/** Design and IT teams for the pilot: half of Product becomes Design, a third of Engineering becomes IT. */
async function addPilotTeams(db: TenantDb) {
  for (const [team, from, every] of [['Design', 'Product', 2], ['IT', 'Engineering', 3]] as const) {
    const exists = await db.findOne(Department, { name: { $regex: `^${escapeRegex(team)}$`, $options: 'i' } });
    if (exists) continue;
    const created = await db.create(Department, { name: team });
    const sourceDept = await db.findOne(Department, { name: from });
    if (!sourceDept) continue;
    const emps = await Employee.find(db.scope({ departmentId: sourceDept.id })).sort({ email: 1 }).select('_id');
    const ops = [];
    for (let i = 0; i < emps.length; i += 1) {
      if ((i + 1) % every === 0) {
        ops.push({ updateOne: { filter: { _id: emps[i]!.id }, update: { $set: { departmentId: created.id } } } });
      }
    }
    if (ops.length) await Employee.bulkWrite(ops);
  }
}

/** What the vendors sent: the bills and the quote the anomaly rules are shown with. */
async function addBillsAndQuotes(db: TenantDb, now: number) {
  const app = (name: string) => db.findOne(App, { name });
  const thisMonth = monthStart(now);
  const today = new Date(now).toISOString().slice(0, 10);

  // Salesforce: the renewal quote is 9% above this year's price (PRICE_TREND)
  const sf = await app('Sales Cloud');
  if (sf) {
    await db.create(RenewalQuote, {
      appId: sf.id, vendorId: sf.vendorId, reference: 'Renewal quote Q-2027-114',
      quotedAmount: Math.round(Number(sf.annualCost) * 1.09), quotedOn: new Date(now - 12 * DAY).toISOString().slice(0, 10),
    });
    await db.create(VendorInvoice, {
      appId: sf.id, vendorId: sf.vendorId, reference: 'SF-INV-88213', periodStart: thisMonth, billedOn: today,
      amount: Math.round(Number(sf.annualCost) / 12), seats: Number(sf.seatsPurchased),
    });
  }

  // Adobe: this month's bill is 38% above the 3-month average (SPEND_ANOMALY)
  const adobe = await app('Creative Cloud for teams');
  if (adobe) {
    const agg = await SpendRecord.aggregate<{ avg: number }>([
      { $match: { merchantId: db.merchantId, appId: adobe.id, periodStart: { $gte: monthStart(now, 3), $lt: thisMonth } } },
      { $group: { _id: null, avg: { $avg: '$amount' } } },
    ]);
    const base = Number(agg[0]?.avg) || Number(adobe.annualCost) / 12;
    await db.create(VendorInvoice, {
      appId: adobe.id, vendorId: adobe.vendorId, reference: 'ADB-VIP-3301-11', periodStart: thisMonth, billedOn: today,
      amount: Math.round(base * 1.38 * 100) / 100,
    });
  }

  // Microsoft: the bill lists 40 more seats than the contract (CONTRACT_MISMATCH)
  const ms = await app('Microsoft 365 E3');
  if (ms) {
    const seats = Number(ms.seatsPurchased) + 40;
    await db.create(VendorInvoice, {
      appId: ms.id, vendorId: ms.vendorId, reference: 'MS-EA-2291-11', periodStart: thisMonth, billedOn: today,
      amount: Math.round((Number(ms.annualCost) / 12) * (seats / Number(ms.seatsPurchased))), seats,
    });
  }
}

/**
 * Weekly saved numbers for the last 6 months, so the pilot report has a "before".
 */
async function addHistory(db: TenantDb, now: number, pilotTeamIds: Set<string>) {
  const today = await measure(db, new Date(now));
  const start = now - PILOT_STARTED_DAYS_AGO * DAY;
  const worse = (v: Values, pilot: boolean): Values => {
    const s = pilot ? 1 : 0.15;
    const seats = Math.round(v.SEATS * (1 + 0.15 * s));
    const activeShare = v.SEATS > 0 ? v.SEATS_ACTIVE / v.SEATS : 0;
    const active = Math.round(seats * Math.max(activeShare - 0.14 * s, 0));
    const due = v.RENEWALS_DUE || (pilot ? 4 : 0);
    return {
      SPEND: Math.round(v.SPEND * (1 + 0.22 * s)),
      SEATS: seats,
      SEATS_ACTIVE: active,
      SEATS_UNUSED: Math.max(seats - active, 0),
      SEATS_NEW: Math.round(v.SEATS_NEW * (1 + 1.4 * s)),
      RENEWALS_DUE: due,
      RENEWALS_ON_TIME: Math.round(due * (1 - 0.45 * s)),
    };
  };
  const blend = (a: Values, b: Values, k: number) =>
    Object.fromEntries(SNAPSHOT_KEYS.map((key) => [key, Math.round((a[key] + (b[key] - a[key]) * k) * 100) / 100])) as Values;

  let weeks = 0;
  for (let w = HISTORY_WEEKS; w >= 1; w--) {
    const at = now - w * 7 * DAY;
    const k = Math.min(Math.max((at - start) / (now - start), 0), 1);
    const values: Measured = new Map();
    for (const [dept, v] of today) values.set(dept, blend(worse(v, dept !== null && pilotTeamIds.has(dept)), v, k));
    await writeSnapshots(db, new Date(at), values);
    weeks++;
  }
  const atStart: Measured = new Map();
  for (const [dept, v] of today) atStart.set(dept, worse(v, dept !== null && pilotTeamIds.has(dept)));
  await writeSnapshots(db, new Date(start), atStart);
  await writeSnapshots(db, new Date(now), today);
  return weeks + 2;
}

/** Reports the company already gets by email. */
async function addScheduledReports(db: TenantDb, now: number) {
  const dev = await User.findOne({ email: 'dev@consultant.app' }).select('_id');
  const reports = [
    { name: 'Monthly spend summary', what: 'SPEND_SUMMARY', cron: '0 9 1 * *', format: 'PDF', recipients: ['kavya@acme.example', 'dev@consultant.app'] },
    { name: 'Weekly renewals coming up', what: 'RENEWALS', cron: '0 9 * * 1', format: 'EMAIL', recipients: ['priya@acme.example', 'meera@acme.example'] },
    { name: 'Quarterly savings progress', what: 'SAVINGS', cron: '0 9 1 1,4,7,10 *', format: 'EXCEL', recipients: ['kavya@acme.example'] },
    { name: 'Pilot results for Design, Sales and IT', what: 'PILOT', cron: '0 9 1 * *', format: 'PDF', recipients: ['dev@consultant.app'] },
  ] as const;
  for (const r of reports) {
    await db.create(ScheduledReport, {
      ...r, recipients: [...r.recipients], nextRunAt: nextRun(r.cron, new Date(now)), createdBy: dev?.id ?? null,
      lastRunAt: new Date(now - 4 * DAY),
    });
  }
  return reports.length;
}

/** Reports & alerts demo data for one company. Safe to run once per company (it skips one that has it). */
export async function seedReports(merchantId: string, opts: { demo?: boolean; now?: number } = {}) {
  const now = opts.now ?? Date.now();
  const demo = opts.demo ?? true;
  return withTenant(merchantId, async (db) => {
    const has = await db.count(MetricSnapshot, {});
    if (has > 0) return { skipped: true };
    await ensureRules(db);
    if (!demo) {
      await writeSnapshots(db, new Date(now));
      return { skipped: false, snapshots: 1 };
    }
    await addPilotTeams(db);
    await addBillsAndQuotes(db, now);
    const teams = await Department.find(db.scope({ name: { $in: PILOT_TEAMS } })).select('_id');
    const days = await addHistory(db, now, new Set(teams.map((t) => t.id)));
    const reports = await addScheduledReports(db, now);
    const anomalies = await detectAnomalies(db, new Date(now));
    return { skipped: false, snapshotDays: days, reports, anomalies: anomalies.found };
  });
}

async function main() {
  await connectDb();
  for (const [slug, demo] of [['acme', true], ['nova', false]] as const) {
    const merchant = await Merchant.findOne({ slug });
    if (!merchant) {
      console.log(`No company "${slug}": run npm run db:seed first.`);
      continue;
    }
    console.log(merchant.name, await seedReports(merchant.id, { demo }));
  }
}

if (require.main === module) {
  main()
    .catch((e) => { console.error('Seed failed:', e.message ?? e); process.exitCode = 1; })
    .finally(() => disconnectDb());
}
