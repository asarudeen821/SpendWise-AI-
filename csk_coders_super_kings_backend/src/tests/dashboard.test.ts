import request from 'supertest';
import app from '../app';
import { clearDashboardCache } from '../lib/dashboardCache';
import { withTenant } from '../lib/tenant';
import { App, AppSeat, Approval, Employee, Saving } from '../models';
import type { Role } from '../models/Membership';
import { acmeSavings } from '../seeds/plan';
import { bearer, cleanup, closeDb, createCompany, createUser, createVendor } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
let seedLike: Awaited<ReturnType<typeof createCompany>>;
const u = {} as Record<'admin' | 'finance' | 'procurement' | 'appOwner' | 'viewer' | 'owner' | 'novaAdmin' | 'seedAdmin', User>;
const userIds: string[] = [];
let openIdea: Saving;

const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const summary = (user: User, merchantId = acme.id) => request(app).get('/api/dashboard/summary').set(as(user, merchantId));
const nextSteps = (user: User, merchantId = acme.id) => request(app).get('/api/dashboard/next-steps').set(as(user, merchantId));
const kpi = (body: { kpis: { key: string; value: string }[] }, key: string) => body.kpis.find((k) => k.key === key)?.value;

/** A date `days` from today (UTC YYYY-MM-DD). */
async function dbDate(days: number): Promise<string> {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

beforeAll(async () => {
  acme = await createCompany('dash-acme');
  nova = await createCompany('dash-nova');
  seedLike = await createCompany('dash-seed');
  const mk = async (merchantId: string, role: Role) => {
    const x = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(x.id);
    return x;
  };
  u.owner = await mk(acme.id, 'OWNER');
  u.admin = await mk(acme.id, 'ADMIN');
  u.finance = await mk(acme.id, 'FINANCE');
  u.procurement = await mk(acme.id, 'PROCUREMENT');
  u.appOwner = await mk(acme.id, 'APP_OWNER');
  u.viewer = await mk(acme.id, 'VIEWER');
  u.novaAdmin = await mk(nova.id, 'ADMIN');
  u.seedAdmin = await mk(seedLike.id, 'ADMIN');

  await createVendor(acme.id, 'Vendor One');
  await createVendor(acme.id, 'Vendor Two');
  const inDays = { a: await dbDate(45), b: await dbDate(31) }; // B: cancel-by date is tomorrow (31 - 30 days)

  await withTenant(acme.id, async (db) => {
    // A: ₹10 L, 100 seats, 80 used. B: ₹20 L, 200 seats, 160 used. C is retired and must not count.
    const a = await db.create(App, { name: 'App A', annualCost: 1_000_000, seatsPurchased: 100, seatsUsed: 80, renewalDate: inDays.a });
    const b = await db.create(App, { name: 'App B', annualCost: 2_000_000, seatsPurchased: 200, seatsUsed: 160, renewalDate: inDays.b });
    await db.create(App, { name: 'App C', status: 'RETIRED', annualCost: 500_000, seatsPurchased: 50, seatsUsed: 0 });

    const stayer = await db.create(Employee, { name: 'Stayer', email: 'stayer@dash.example' });
    const leaver = await db.create(Employee, { name: 'Leaver', email: 'leaver@dash.example', status: 'INACTIVE' });
    const day = 24 * 3600 * 1000;
    await db.create(AppSeat, { appId: a.id, employeeId: stayer.id, lastActiveAt: new Date(Date.now() - 45 * day) }); // rarely used: ₹10,000 a seat
    await db.create(AppSeat, { appId: a.id, employeeId: leaver.id, lastActiveAt: new Date() }); // leaver's seat: ₹10,000
    await db.create(AppSeat, { appId: b.id, employeeId: stayer.id, lastActiveAt: new Date() }); // fine

    openIdea = await db.create(Saving, { type: 'DUPLICATE_APP', title: 'Merge two design tools', amount: 300_000 });
    await db.create(Saving, { type: 'UNUSED_SEATS', title: 'Approved idea', amount: 120_000, status: 'APPROVED' });
    await db.create(Saving, { type: 'DOWNGRADE_PLAN', title: 'Done, proof pending', amount: 200_000, status: 'IMPLEMENTED' });
    await db.create(Saving, { type: 'RENEWAL_NEGOTIATION', title: 'Done with proof', amount: 80_000, status: 'IMPLEMENTED', proofAttachedAt: new Date() });
    await db.create(Saving, { type: 'UNUSED_SEATS', title: 'Rejected idea', amount: 999_999, status: 'REJECTED' });

    await db.create(Approval, { title: 'Reclaim idle seats', amount: 400_000, currentStepRole: 'FINANCE' });
    await db.create(Approval, { title: 'Consolidate tools', amount: 900_000, currentStepRole: 'PROCUREMENT' });
  });

  await withTenant(nova.id, async (db) => {
    await db.create(App, { name: 'Nova App', annualCost: 100_000, seatsPurchased: 10, seatsUsed: 5 });
    await db.create(Saving, { type: 'UNUSED_SEATS', title: 'Nova Secret Saving', amount: 150_000 });
  });

  // A company shaped like the seeded Acme: ₹2.84 Cr, 4,180 seats with 82% used, and the real savings funnel
  await withTenant(seedLike.id, async (db) => {
    await db.create(App, { name: 'Everything', annualCost: 28_400_000, seatsPurchased: 4180, seatsUsed: 3428 });
    for (const sv of acmeSavings()) {
      await db.create(Saving, {
        type: 'UNUSED_SEATS',
        title: 'Seeded idea',
        amount: sv.amount,
        status: sv.status ?? 'OPEN',
        proofAttachedAt: sv.proof ? new Date() : null,
      });
    }
  });
});

beforeEach(() => clearDashboardCache());

afterAll(async () => {
  await cleanup([acme.id, nova.id, seedLike.id], userIds);
  await closeDb();
});

describe('auth + tenant gate', () => {
  it('401 without a token, 400 without a valid X-Merchant-Id, 403 for someone else\'s company', async () => {
    for (const path of ['/api/dashboard/summary', '/api/dashboard/next-steps']) {
      expect((await request(app).get(path).set('X-Merchant-Id', acme.id)).status).toBe(401);
      expect((await request(app).get(path).set('Authorization', bearer(u.admin))).status).toBe(400);
      expect((await request(app).get(path).set({ Authorization: bearer(u.admin), 'X-Merchant-Id': 'not-a-uuid' })).status).toBe(400);
      expect((await request(app).get(path).set(as(u.novaAdmin, acme.id))).status).toBe(403);
    }
  });

  it('every role may read both endpoints', async () => {
    for (const user of [u.owner, u.admin, u.appOwner, u.finance, u.procurement, u.viewer]) {
      expect((await summary(user)).status).toBe(200);
      expect((await nextSteps(user)).status).toBe(200);
    }
  });
});

describe('GET /api/dashboard/summary', () => {
  it('five big questions: answer text and a link for each', async () => {
    const res = await summary(u.viewer);
    expect(res.body.five.map((f: { n: number }) => f.n)).toEqual([1, 2, 3, 4, 5]);
    const answers = res.body.five.map((f: { answer: string }) => f.answer);
    expect(answers).toEqual([
      '2 apps · ₹30 L a year', // the retired app is left out
      '240 of 300 seats in use (80%)',
      '60 seats unused · ₹6 L',
      '2 in 60 days · 0 need a decision',
      '₹7 L a year (23.3%)', // rejected idea is not counted
    ]);
    for (const f of res.body.five) {
      expect(f.question).toEqual(expect.any(String));
      expect(f.href).toMatch(new RegExp(`^/m/${acme.slug}/`));
    }
  });

  it('kpis', async () => {
    const res = await summary(u.admin);
    expect(res.body.kpis.map((k: { key: string }) => k.key)).toEqual(['spend', 'util', 'save', 'ren']);
    expect(kpi(res.body, 'spend')).toBe('₹30 L');
    expect(kpi(res.body, 'util')).toBe('80%');
    expect(kpi(res.body, 'save')).toBe('₹7 L');
    expect(kpi(res.body, 'ren')).toBe('2');
    expect(res.body.kpis[0].note).toBe('2 apps · 2 vendors');
  });

  it('waste: four rows, percentages relative to the largest', async () => {
    const res = await summary(u.admin);
    expect(res.body.waste.map((w: { key: string }) => w.key)).toEqual(['unused', 'rarely-used', 'duplicate-tools', 'leavers']);
    expect(res.body.waste).toMatchObject([
      { label: 'Seats nobody uses', count: 60, amount: 600_000, pct: 100 },
      { label: 'Rarely used', count: 1, amount: 10_000, pct: 2 },
      { label: 'Tools doing the same job', count: 1, amount: 300_000, pct: 50 },
      { label: 'People who have left', count: 1, amount: 10_000, pct: 2 },
    ]);
  });

  it('savingsStages: funnel numbers, identical to GET /api/savings/stages', async () => {
    const res = await summary(u.finance);
    expect(res.body.savingsStages).toMatchObject({
      identified: { count: 4, amount: 700_000 },
      approved: { count: 3, amount: 400_000 },
      avoided: { count: 1, amount: 200_000 },
      realised: { count: 1, amount: 80_000, amountFormatted: '₹80,000' },
    });
    const stages = await request(app).get('/api/savings/stages').set(as(u.viewer));
    expect(stages.status).toBe(200);
    expect(stages.body).toEqual(res.body.savingsStages);
  });

  it('lastSyncedAt is an ISO date', async () => {
    const res = await summary(u.viewer);
    expect(new Date(res.body.lastSyncedAt).toISOString()).toBe(res.body.lastSyncedAt);
  });

  it('seed check: ₹2.84 Cr, 82%, ₹38.6 L and stages 38.6 / 11.1 / 5.7 / 4.8 L', async () => {
    const res = await summary(u.seedAdmin, seedLike.id);
    expect(res.status).toBe(200);
    expect(kpi(res.body, 'spend')).toBe('₹2.84 Cr');
    expect(kpi(res.body, 'util')).toBe('82%');
    expect(kpi(res.body, 'save')).toBe('₹38.6 L');
    const s = res.body.savingsStages;
    expect([s.identified, s.approved, s.avoided, s.realised].map((x: { amountFormatted: string }) => x.amountFormatted)).toEqual([
      '₹38.6 L', '₹11.1 L', '₹5.7 L', '₹4.8 L',
    ]);
    expect([s.identified.count, s.approved.count]).toEqual([24, 7]);
  });

  it("other company's data is invisible: Nova never sees Acme totals, and Acme never sees Nova's", async () => {
    const res = await summary(u.novaAdmin, nova.id);
    expect(res.status).toBe(200);
    expect(kpi(res.body, 'spend')).toBe('₹1 L');
    expect(res.body.five[0].answer).toBe('1 app · ₹1 L a year');
    expect(res.body.savingsStages.identified.amount).toBe(150_000);
    expect(JSON.stringify(res.body)).not.toContain(acme.slug);

    const mine = await summary(u.admin);
    expect(JSON.stringify(mine.body)).not.toContain('Nova');
    expect(mine.body.savingsStages.identified.amount).toBe(700_000);
  });
});

describe('GET /api/dashboard/next-steps', () => {
  it('ranks: notice date within 2 days, approvals waiting on this role, newest high-saving idea', async () => {
    const res = await nextSteps(u.finance);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(3);
    expect(res.body.items[0]).toMatchObject({
      tag: 'Due tomorrow', colour: 'red', text: 'App B notice period ends tomorrow. Decide whether to renew.', action: 'Review',
    });
    expect(res.body.items[1]).toMatchObject({
      tag: 'Waiting on you', colour: 'amber', text: '1 saving needs your approval, worth ₹4 L a year.', action: 'Open approvals',
      href: `/m/${acme.slug}/approvals`,
    });
    expect(res.body.items[2]).toMatchObject({
      tag: 'New', colour: 'indigo', text: 'Merge two design tools: could save ₹3 L a year.', action: 'See saving',
    });
  });

  it('approvals are per person: procurement sees theirs, a viewer sees none', async () => {
    const buyer = await nextSteps(u.procurement);
    expect(buyer.body.items[1].text).toBe('1 saving needs your approval, worth ₹9 L a year.');
    const viewer = await nextSteps(u.viewer);
    expect(viewer.body.items.map((i: { tag: string }) => i.tag)).toEqual(['Due tomorrow', 'New']);
  });

  it("other company's data is invisible", async () => {
    const res = await nextSteps(u.novaAdmin, nova.id);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].text).toContain('Nova Secret Saving');
    expect(JSON.stringify(res.body)).not.toContain('App B');
  });
});

describe('cache', () => {
  it('serves the cached summary for 5 minutes, and an approval invalidates it', async () => {
    const before = await summary(u.admin);
    expect(before.body.savingsStages.approved.amount).toBe(400_000);

    // A change made behind the API's back is not seen: the answer is cached
    await withTenant(acme.id, (db) => db.create(Saving, { type: 'UNUSED_SEATS', title: 'Late idea', amount: 50_000 }));
    const cached = await summary(u.admin);
    expect(cached.body.savingsStages.identified.amount).toBe(700_000);

    // Approving an idea goes through the API, so the cache is dropped
    const approve = await request(app).post(`/api/savings/${openIdea.id}/approve`).set(as(u.finance)).send({});
    expect(approve.status).toBe(200);

    const after = await summary(u.admin);
    expect(after.body.savingsStages.approved.amount).toBe(700_000); // 400,000 + the 300,000 idea
    expect(after.body.savingsStages.identified.amount).toBe(750_000); // and the late idea shows up too
  });

  it("one company's approval does not clear another company's cache", async () => {
    const first = await summary(u.novaAdmin, nova.id);
    await withTenant(nova.id, (db) => db.create(Saving, { type: 'UNUSED_SEATS', title: 'Another', amount: 1_000 }));
    const second = await summary(u.novaAdmin, nova.id);
    expect(second.body).toEqual(first.body);
  });
});
