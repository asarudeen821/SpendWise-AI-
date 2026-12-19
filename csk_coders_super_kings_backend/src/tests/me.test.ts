import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { Approval, Membership, User } from '../models';
import type { Role } from '../models/Membership';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
let paused: Awaited<ReturnType<typeof createCompany>>;
let other: Awaited<ReturnType<typeof createCompany>>;
let finance: Awaited<ReturnType<typeof createUser>>;
let stranger: Awaited<ReturnType<typeof createUser>>;
const userIds: string[] = [];

const approve = (merchantId: string, v: Partial<Approval>) =>
  withTenant(merchantId, (db) => db.create(Approval, { title: 'Renew X', ...v }));

beforeAll(async () => {
  acme = await createCompany('acme');
  nova = await createCompany('nova');
  paused = await createCompany('paused', true);
  other = await createCompany('other');
  const mk = async (memberships: { merchantId: string; role: Role }[]) => {
    const u = await createUser({ memberships });
    userIds.push(u.id);
    return u;
  };
  finance = await mk([
    { merchantId: acme.id, role: 'FINANCE' },
    { merchantId: nova.id, role: 'VIEWER' },
    { merchantId: paused.id, role: 'ADMIN' },
  ]);
  await User.updateOne({ _id: finance.id }, { $set: { name: 'Kavya Named' } });
  stranger = await mk([{ merchantId: other.id, role: 'FINANCE' }]);

  // acme: 2 waiting on FINANCE, 1 on PROCUREMENT (not me), 1 on me by name, 1 already decided
  await approve(acme.id, { currentStepRole: 'FINANCE' });
  await approve(acme.id, { currentStepRole: 'FINANCE' });
  await approve(acme.id, { currentStepRole: 'PROCUREMENT' });
  await approve(acme.id, { currentStepName: 'kavya named' });
  await approve(acme.id, { currentStepRole: 'FINANCE', status: 'APPROVED' });
  // nova: my role there is VIEWER, so a FINANCE step is not mine
  await approve(nova.id, { currentStepRole: 'FINANCE' });
  // another company's pending approvals must never leak to me
  await approve(other.id, { currentStepRole: 'FINANCE' });
});

afterAll(async () => {
  await cleanup([acme.id, nova.id, paused.id, other.id], userIds);
  await closeDb();
});

describe('GET /api/me/memberships', () => {
  it('401 without a token', async () => {
    expect((await request(app).get('/api/me/memberships')).status).toBe(401);
  });

  it('returns only the caller\'s own memberships, shaped for the chooser', async () => {
    const res = await request(app).get('/api/me/memberships').set('Authorization', bearer(finance));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(3);
    expect(res.body.map((m: { merchantId: string }) => m.merchantId)).not.toContain(other.id);
    expect(res.body[0]).toEqual(
      expect.objectContaining({ merchantId: expect.any(String), slug: expect.any(String), name: expect.any(String), role: expect.any(String), status: expect.any(String), pendingForYou: expect.any(Number) }),
    );
    expect(res.body[0]).toHaveProperty('logoUrl');
    expect(res.body[0]).toHaveProperty('lastOpenedAt');
  });

  it('a user with other memberships cannot see this one (isolation both ways)', async () => {
    const res = await request(app).get('/api/me/memberships').set('Authorization', bearer(stranger));
    expect(res.body.map((m: { merchantId: string }) => m.merchantId)).toEqual([other.id]);
    expect(res.body[0].pendingForYou).toBe(1); // only its own company's approval
  });

  it('counts pendingForYou by role or name, only PENDING, per company', async () => {
    const res = await request(app).get('/api/me/memberships').set('Authorization', bearer(finance));
    const by = Object.fromEntries(res.body.map((m: { merchantId: string; pendingForYou: number }) => [m.merchantId, m.pendingForYou]));
    expect(by[acme.id]).toBe(3); // 2 by role + 1 by name; PROCUREMENT and APPROVED excluded
    expect(by[nova.id]).toBe(0);
    expect(by[paused.id]).toBe(0);
  });

  it('marks paused companies as PAUSED', async () => {
    const res = await request(app).get('/api/me/memberships').set('Authorization', bearer(finance));
    const status = Object.fromEntries(res.body.map((m: { merchantId: string; status: string }) => [m.merchantId, m.status]));
    expect(status).toMatchObject({ [acme.id]: 'ACTIVE', [paused.id]: 'PAUSED' });
  });

  it('orders by lastOpenedAt desc, then name', async () => {
    await Membership.updateOne({ userId: finance.id, merchantId: nova.id }, { $set: { lastOpenedAt: new Date('2026-01-01') } });
    await Membership.updateOne({ userId: finance.id, merchantId: acme.id }, { $set: { lastOpenedAt: new Date('2026-02-01') } });
    const res = await request(app).get('/api/me/memberships').set('Authorization', bearer(finance));
    expect(res.body.map((m: { merchantId: string }) => m.merchantId)).toEqual([acme.id, nova.id, paused.id]);
    expect(res.body[0].lastOpenedAt).toBe('2026-02-01T00:00:00.000Z');
    expect(res.body[2].lastOpenedAt).toBeNull();
  });
});

describe('PATCH /api/me', () => {
  const patch = (u: typeof finance, body: unknown) => request(app).patch('/api/me').set('Authorization', bearer(u)).send(body as object);

  it('401 without a token', async () => {
    expect((await request(app).patch('/api/me').send({ lastMerchantId: acme.id })).status).toBe(401);
  });

  it('sets lastMerchantId and the membership lastOpenedAt', async () => {
    const res = await patch(finance, { lastMerchantId: nova.id });
    expect(res.status).toBe(200);
    expect(res.body.lastMerchantId).toBe(nova.id);
    expect((await User.findById(finance.id))!.lastMerchantId).toBe(nova.id);
    const m = await Membership.findOne({ userId: finance.id, merchantId: nova.id });
    expect(m!.lastOpenedAt!.getTime()).toBeGreaterThan(Date.now() - 10_000);
    const list = await request(app).get('/api/me/memberships').set('Authorization', bearer(finance));
    expect(list.body[0].merchantId).toBe(nova.id);
  });

  it('403 for a company the user does not belong to', async () => {
    const res = await patch(finance, { lastMerchantId: other.id });
    expect(res.status).toBe(403);
    expect((await User.findById(finance.id))!.lastMerchantId).toBe(nova.id);
  });

  it('403 COMPANY_PAUSED for a paused company', async () => {
    const res = await patch(finance, { lastMerchantId: paused.id });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('COMPANY_PAUSED');
  });

  it('400 on a bad id, a missing field or unknown keys', async () => {
    const bad = await patch(finance, { lastMerchantId: 'nope' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.lastMerchantId).toBeDefined();
    expect((await patch(finance, {})).status).toBe(400);
    expect((await patch(finance, { lastMerchantId: acme.id, role: 'OWNER' })).status).toBe(400);
  });
});
