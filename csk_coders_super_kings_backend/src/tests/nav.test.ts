import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, Application, Approval, Contract, Employee, Integration, Saving, User, Vendor } from '../models';
import { linkSubscriptions } from '../services/applications/link';
import type { Role } from '../models/Membership';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type TestUser = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const u = {} as Record<'admin' | 'finance' | 'novaAdmin', TestUser>;
const userIds: string[] = [];
const DAY = 24 * 3600 * 1000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);

const counts = (user: TestUser, merchantId = acme.id) =>
  request(app).get('/api/nav/counts').set({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });

async function fill(merchantId: string, scale: number) {
  await withTenant(merchantId, async (db) => {
    const vendor = await db.create(Vendor, { name: 'Zoom' });
    const a1 = await db.create(App, { name: 'Zoom', vendorId: vendor.id, seatsPurchased: 10 * scale, renewalDate: inDays(5) });
    await db.create(App, { name: 'Miro', seatsPurchased: 5, renewalDate: inDays(45) });
    await db.create(App, { name: 'HipChat', status: 'RETIRED', seatsPurchased: 99, renewalDate: inDays(3) });
    // Applications: Zoom + Miro (approved, from their subscriptions), one found on a card, one blocked
    await linkSubscriptions(db);
    await db.create(Application, { name: 'Notion', normalisedName: 'notion', foundBy: ['CARD'], status: 'NOT_APPROVED' });
    await db.create(Application, { name: 'Trello', normalisedName: 'trello', foundBy: ['SSO'], status: 'BLOCKED' });
    await db.create(Contract, { vendorId: vendor.id, appId: a1.id, startDate: inDays(-360), endDate: inDays(5) });
    await db.create(Contract, { vendorId: vendor.id, appId: null, startDate: inDays(-300), endDate: inDays(20) }); // a vendor-wide contract
    await db.create(Employee, { name: 'A', email: `a-${merchantId}@x.example` });
    await db.create(Employee, { name: 'B', email: `b-${merchantId}@x.example`, status: 'INACTIVE' });
    await db.create(Saving, { type: 'UNUSED_SEATS', title: 'Open one', amount: 1 });
    await db.create(Saving, { type: 'UNUSED_SEATS', title: 'Approved one', amount: 1, status: 'APPROVED' });
    await db.create(Saving, { type: 'UNUSED_SEATS', title: 'Rejected one', amount: 1, status: 'REJECTED' });
    await db.create(Integration, { key: 'zoho_books', status: 'CONNECTED' });
    await db.create(Integration, { key: 'keka', status: 'NEEDS_ATTENTION', lastError: 'The sign-in expired' });
  });
}

beforeAll(async () => {
  acme = await createCompany('nav-acme');
  nova = await createCompany('nav-nova');
  const mk = async (merchantId: string, role: Role) => {
    const x = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(x.id);
    return x;
  };
  u.admin = await mk(acme.id, 'ADMIN');
  u.finance = await mk(acme.id, 'FINANCE');
  u.novaAdmin = await mk(nova.id, 'ADMIN');
  await User.updateOne({ _id: u.finance.id }, { $set: { name: 'Kavya Rao' } });
  await fill(acme.id, 1);
  await fill(nova.id, 7);
  await withTenant(acme.id, (db) =>
    Promise.all([
      db.create(Approval, { title: 'For admins', currentStepRole: 'ADMIN' }),
      db.create(Approval, { title: 'For finance', currentStepRole: 'FINANCE' }),
      db.create(Approval, { title: 'For Kavya by name', currentStepName: 'kavya rao' }),
      db.create(Approval, { title: 'Done already', currentStepRole: 'ADMIN', status: 'APPROVED' }),
    ]));
});
afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('GET /api/nav/counts', () => {
  it('counts this company only, by the badge rules', async () => {
    const res = await counts(u.admin);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      subscriptions: 2, // not retired
      applications: 3, // approved + not approved; blocked apps don't count
      vendors: 1,
      contracts: 2,
      licences: 15, // seats of apps that aren't retired
      people: 2, // everyone on the People list, leavers included (the board counts 4,210)
      recommendations: 1, // open savings
      approvals: 1, // waiting on ADMIN
      execution: 1, // approved savings
      renewals: 2, // Zoom app in 5 days + the vendor-wide contract in 20; Miro (45) and HipChat (retired) don't count
      integrationIssues: 1,
    });
  });

  it("approvals follow the person's role or name", async () => {
    expect((await counts(u.finance)).body.approvals).toBe(2);
  });

  it('Nova sees its own numbers; 401 / 403', async () => {
    expect((await counts(u.novaAdmin, nova.id)).body.licences).toBe(75);
    expect((await request(app).get('/api/nav/counts').set('X-Merchant-Id', acme.id)).status).toBe(401);
    expect((await counts(u.novaAdmin, acme.id)).status).toBe(403);
  });
});
