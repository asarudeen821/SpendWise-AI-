import crypto from 'crypto';
import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { AuditLog, Membership, Notification, User } from '../models';
import type { Role } from '../models/Membership';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type TUser = Awaited<ReturnType<typeof createUser>>;
const merchantIds: string[] = [];
const userIds: string[] = [];

const company = async (label: string, paused = false) => {
  const c = await createCompany(label, paused);
  merchantIds.push(c.id);
  return c;
};
const member = async (merchantId: string, role: Role) => {
  const u = await createUser({ memberships: [{ merchantId, role }] });
  userIds.push(u.id);
  return u;
};
const join = (u: TUser, merchantId: string, role: Role) => Membership.create({ userId: u.id, merchantId, role });
const leave = (u: TUser | null, merchantId: string) => {
  const r = request(app).delete(`/api/memberships/${merchantId}`);
  return u ? r.set('Authorization', bearer(u)) : r;
};

afterAll(async () => {
  await cleanup(merchantIds, userIds);
  await closeDb();
});

describe('DELETE /api/memberships/:merchantId (leave company)', () => {
  it('the only OWNER cannot leave: 422 LAST_OWNER, membership kept', async () => {
    const co = await company('leave-solo');
    const owner = await member(co.id, 'OWNER');
    await member(co.id, 'ADMIN'); // an admin is not an owner
    const res = await leave(owner, co.id);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('LAST_OWNER');
    expect(await Membership.countDocuments({ userId: owner.id, merchantId: co.id })).toBe(1);
  });

  it('with a second OWNER, an owner may leave: membership gone, last company cleared, audited, the others told', async () => {
    const co = await company('leave-two');
    const a = await member(co.id, 'OWNER');
    const b = await member(co.id, 'OWNER');
    const admin = await member(co.id, 'ADMIN');
    const viewer = await member(co.id, 'VIEWER');
    await User.updateOne({ _id: a.id }, { $set: { lastMerchantId: co.id } });

    expect((await leave(a, co.id)).status).toBe(204);
    expect(await Membership.countDocuments({ userId: a.id, merchantId: co.id })).toBe(0);
    expect((await User.findById(a.id))!.lastMerchantId).toBeNull();
    expect((await request(app).get('/api/profile').set('Authorization', bearer(a))).body.companies).toEqual([]);
    // and the company is closed to them now
    expect((await request(app).get('/api/overview').set({ Authorization: bearer(a), 'X-Merchant-Id': co.id })).status).toBe(403);

    const logs = await withTenant(co.id, (db) => db.find(AuditLog, { action: 'membership.left' }));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ actorId: a.id, merchantId: co.id, entityType: 'Membership' });
    expect(logs[0].meta).toEqual({ role: 'OWNER' });

    const told = await withTenant(co.id, (db) => db.find(Notification, { type: 'membership.left' }));
    expect(told.map((n) => n.userId).sort()).toEqual([b.id, admin.id].sort()); // owners and admins, not viewers, not the leaver
    expect(told.map((n) => n.userId)).not.toContain(viewer.id);

    // b is now the only owner
    expect((await leave(b, co.id)).status).toBe(422);
  });

  it('GET /api/profile says up front who is the last owner (so the screen hides Leave)', async () => {
    const co = await company('leave-flag');
    const owner = await member(co.id, 'OWNER');
    const admin = await member(co.id, 'ADMIN');
    const companiesOf = async (u: TUser) =>
      (await request(app).get('/api/profile').set('Authorization', bearer(u))).body.companies as {
        merchantId: string;
        isLastOwner: boolean;
      }[];

    expect((await companiesOf(owner)).find((c) => c.merchantId === co.id)?.isLastOwner).toBe(true);
    expect((await companiesOf(admin)).find((c) => c.merchantId === co.id)?.isLastOwner).toBe(false);

    const second = await member(co.id, 'OWNER');
    expect((await companiesOf(owner)).find((c) => c.merchantId === co.id)?.isLastOwner).toBe(false);
    expect((await companiesOf(second)).find((c) => c.merchantId === co.id)?.isLastOwner).toBe(false);
  });

  it('any non-owner role may leave; a paused company can be left too', async () => {
    const co = await company('leave-roles', true);
    await member(co.id, 'OWNER');
    for (const role of ['ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER'] as Role[]) {
      const u = await member(co.id, role);
      expect((await leave(u, co.id)).status).toBe(204);
    }
  });

  it("only touches the caller's own membership in the named company", async () => {
    const acme = await company('leave-acme');
    const nova = await company('leave-nova');
    const dev = await member(acme.id, 'ADMIN');
    await join(dev, nova.id, 'ADMIN');
    await member(acme.id, 'OWNER');
    expect((await leave(dev, acme.id)).status).toBe(204);
    expect(await Membership.countDocuments({ userId: dev.id, merchantId: nova.id })).toBe(1);
  });

  it("404 for a company you don't belong to (or that doesn't exist); 400 bad id; 401 signed out", async () => {
    const co = await company('leave-other');
    await member(co.id, 'OWNER');
    const outsider = await member((await company('leave-own')).id, 'OWNER');
    expect((await leave(outsider, co.id)).status).toBe(404);
    expect((await leave(outsider, crypto.randomUUID())).status).toBe(404);
    expect((await leave(outsider, 'not-a-uuid')).status).toBe(400);
    expect((await leave(null, co.id)).status).toBe(401);
  });
});
