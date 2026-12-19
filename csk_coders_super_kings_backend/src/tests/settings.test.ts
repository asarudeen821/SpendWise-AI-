import request from 'supertest';
import app from '../app';
import { writeAudit } from '../lib/audit';
import { outbox } from '../lib/mailer';
import { withTenant } from '../lib/tenant';
import { App, AppSeat, AuditLog, Department, Employee, Invite, Membership, Merchant, Notification, User } from '../models';
import type { Role } from '../models/Membership';
import { auditTypeOf, purgeRemovedCompanies } from '../services/settings.service';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type TUser = Awaited<ReturnType<typeof createUser>>;
type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
const merchantIds: string[] = [];
const userIds: string[] = [];

const company = async (label: string) => {
  const c = await createCompany(label);
  merchantIds.push(c.id);
  return c;
};
const member = async (merchantId: string, role: Role) => {
  const u = await createUser({ memberships: [{ merchantId, role }] });
  userIds.push(u.id);
  return u;
};
const call = (u: TUser, merchantId: string, method: Method, url: string, body?: unknown) => {
  const r = request(app)[method](url).set({ Authorization: bearer(u), 'X-Merchant-Id': merchantId });
  return body === undefined ? r : r.send(body as object);
};
const membershipOf = (u: TUser, merchantId: string) => Membership.findOne({ userId: u.id, merchantId });
const removedAt = async (merchantId: string) => (await Merchant.findById(merchantId))?.deletedAt ?? null;
const setRemovedAt = (merchantId: string, when: Date) =>
  Merchant.updateOne({ _id: merchantId }, { $set: { deletedAt: when } });
const departmentHead = (merchantId: string, id: string) =>
  withTenant(merchantId, async (db) => (await db.findById(Department, id))?.headUserId ?? null);
const auditRows = (merchantId: string, action: string) =>
  withTenant(merchantId, (db) => db.find(AuditLog, { action }).sort({ createdAt: 1 }));

/** Two companies, each with an owner, an admin, finance and a viewer. */
async function twoCompanies(label: string) {
  const a = await company(`${label}-a`);
  const b = await company(`${label}-b`);
  const [owner, admin, finance, viewer, otherOwner] = await Promise.all([
    member(a.id, 'OWNER'), member(a.id, 'ADMIN'), member(a.id, 'FINANCE'), member(a.id, 'VIEWER'), member(b.id, 'OWNER'),
  ]);
  return { a, b, owner, admin, finance, viewer, otherOwner };
}

afterAll(async () => {
  await cleanup(merchantIds, userIds);
  await closeDb();
});

// ================================================================ general

describe('GET/PATCH /api/merchant (general)', () => {
  it('everyone reads; OWNER/ADMIN save; old -> new is audited; nothing audited when nothing changed', async () => {
    const { a, admin, viewer } = await twoCompanies('gen');
    expect((await call(viewer, a.id, 'get', '/api/merchant')).body).toMatchObject({ id: a.id, name: a.name });

    const res = await call(admin, a.id, 'patch', '/api/merchant', { name: 'Renamed Co', timeZone: 'Europe/London', fyStartMonth: 1 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Renamed Co', timeZone: 'Europe/London', fyStartMonth: 1 });
    const [log] = await auditRows(a.id, 'merchant.update');
    expect(log.actorId).toBe(admin.id);
    expect(log.meta).toMatchObject({
      changes: {
        name: { from: a.name, to: 'Renamed Co' },
        timeZone: { from: 'Asia/Kolkata', to: 'Europe/London' },
        fyStartMonth: { from: 4, to: 1 },
      },
    });

    expect((await call(admin, a.id, 'patch', '/api/merchant', { name: 'Renamed Co' })).status).toBe(200);
    expect(await auditRows(a.id, 'merchant.update')).toHaveLength(1);
  });

  it('wrong role 403, other company 403, validation 400', async () => {
    const { a, b, finance, viewer, otherOwner } = await twoCompanies('gen2');
    expect((await call(finance, a.id, 'patch', '/api/merchant', { name: 'Nope' })).status).toBe(403);
    expect((await call(viewer, a.id, 'patch', '/api/merchant', { name: 'Nope' })).status).toBe(403);
    expect((await call(otherOwner, a.id, 'patch', '/api/merchant', { name: 'Nope' })).status).toBe(403);
    expect((await call(otherOwner, a.id, 'get', '/api/merchant')).status).toBe(403);

    const bad = await call(otherOwner, b.id, 'patch', '/api/merchant', { timeZone: 'Mars/Olympus_Mons' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.timeZone).toBe('Choose a valid time zone');
    expect((await call(otherOwner, b.id, 'patch', '/api/merchant', { merchantId: a.id })).status).toBe(400);
    expect((await Merchant.findById(a.id))!.name).toBe(a.name);
  });
});

describe('logo and invites (routes the settings screen shares with onboarding)', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

  it('sets and removes the logo (old -> new audited); viewers 403; bad file 400', async () => {
    const { a, admin, viewer } = await twoCompanies('logo');
    const set = await call(admin, a.id, 'post', '/api/merchant/logo', { dataUrl: PNG });
    expect(set.status).toBe(200);
    expect((await call(admin, a.id, 'delete', '/api/merchant/logo')).status).toBe(204);
    const logs = await auditRows(a.id, 'merchant.logo');
    expect(logs.map((l) => l.meta)).toMatchObject([
      { changes: { logo: { from: null, to: 'new logo' } } },
      { changes: { logo: { from: 'previous logo', to: null } } },
    ]);
    expect((await call(viewer, a.id, 'post', '/api/merchant/logo', { dataUrl: PNG })).status).toBe(403);
    expect((await call(admin, a.id, 'post', '/api/merchant/logo', { dataUrl: 'data:text/plain;base64,aGk=' })).status).toBe(400);
  });

  it('POST /api/invites answers as before and audits each new invite with old -> new', async () => {
    const { a, admin, viewer } = await twoCompanies('inv0');
    const res = await call(admin, a.id, 'post', '/api/invites', { invites: [{ email: 'New.Person@Example.com', role: 'FINANCE' }] });
    expect(res.status).toBe(201);
    expect(res.body.results[0]).toMatchObject({ email: 'new.person@example.com', role: 'FINANCE', status: 'INVITED' });
    const [log] = await auditRows(a.id, 'invite.create');
    expect(log.meta).toMatchObject({ item: 'new.person@example.com', changes: { status: { from: null, to: 'PENDING' }, role: { from: null, to: 'FINANCE' } } });
    expect((await call(viewer, a.id, 'post', '/api/invites', { invites: [{ email: 'x@example.com', role: 'ADMIN' }] })).status).toBe(403);
  });
});

// ================================================================ members

describe('/api/members', () => {
  it('lists members (owners first) and pending invites, marks you; admins only', async () => {
    const { a, owner, admin, finance, viewer, otherOwner } = await twoCompanies('mem-list');
    await call(admin, a.id, 'post', '/api/invites', { invites: [{ email: 'new.hire@test.example', role: 'FINANCE' }] });

    const res = await call(admin, a.id, 'get', '/api/members');
    expect(res.status).toBe(200);
    expect(res.body.nextCursor).toBeNull();
    const ids = res.body.items.map((i: { userId: string | null }) => i.userId);
    expect(ids.slice(0, 2)).toEqual([owner.id, admin.id]);
    expect(ids).toEqual(expect.arrayContaining([finance.id, viewer.id]));
    expect(ids).not.toContain(otherOwner.id); // another company's people never show
    expect(res.body.items.find((i: { userId: string }) => i.userId === admin.id)).toMatchObject({ isYou: true, status: 'ACTIVE' });
    const invite = res.body.items.find((i: { status: string }) => i.status === 'INVITED');
    expect(invite).toMatchObject({ email: 'new.hire@test.example', role: 'FINANCE', kind: 'INVITE', expired: false, isYou: false });

    expect((await call(finance, a.id, 'get', '/api/members')).status).toBe(403);
    expect((await call(viewer, a.id, 'get', '/api/members')).status).toBe(403);
  });

  it('changes a role: audited old -> new and the person is told', async () => {
    const { a, admin, viewer } = await twoCompanies('mem-role');
    const m = await membershipOf(viewer, a.id);
    const res = await call(admin, a.id, 'patch', `/api/members/${m!.id}`, { role: 'FINANCE' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: m!.id, userId: viewer.id, role: 'FINANCE' });
    expect((await membershipOf(viewer, a.id))!.role).toBe('FINANCE');

    const [log] = await auditRows(a.id, 'member.role_change');
    expect(log.meta).toMatchObject({ changes: { role: { from: 'VIEWER', to: 'FINANCE' } } });
    const told = await withTenant(a.id, (db) => db.find(Notification, { type: 'member.role_changed' }));
    expect(told.map((n) => n.userId)).toEqual([viewer.id]);
  });

  it('only an owner makes or changes an owner (403 OWNER_ONLY); bad role 400; other company 404', async () => {
    const { a, b, owner, admin, finance, viewer, otherOwner } = await twoCompanies('mem-owner');
    const viewerM = await membershipOf(viewer, a.id);
    const ownerM = await membershipOf(owner, a.id);

    let res = await call(admin, a.id, 'patch', `/api/members/${viewerM!.id}`, { role: 'OWNER' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('OWNER_ONLY');
    res = await call(admin, a.id, 'patch', `/api/members/${ownerM!.id}`, { role: 'VIEWER' });
    expect(res.body.error.code).toBe('OWNER_ONLY');
    expect((await call(finance, a.id, 'patch', `/api/members/${viewerM!.id}`, { role: 'ADMIN' })).status).toBe(403);

    res = await call(admin, a.id, 'patch', `/api/members/${viewerM!.id}`, { role: 'SUPERUSER' });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.role).toBeDefined();
    expect((await call(admin, a.id, 'patch', '/api/members/not-a-uuid', { role: 'VIEWER' })).status).toBe(400);

    // a membership of another company is invisible from here
    const otherM = await membershipOf(otherOwner, b.id);
    expect((await call(owner, a.id, 'patch', `/api/members/${otherM!.id}`, { role: 'VIEWER' })).status).toBe(404);
    expect((await membershipOf(otherOwner, b.id))!.role).toBe('OWNER');

    // an owner can make an owner
    expect((await call(owner, a.id, 'patch', `/api/members/${viewerM!.id}`, { role: 'OWNER' })).status).toBe(200);
  });

  it('there is always one owner: the last owner cannot step down (422 LAST_OWNER), one of two can', async () => {
    const co = await company('mem-last');
    const solo = await member(co.id, 'OWNER');
    const soloM = await membershipOf(solo, co.id);
    const res = await call(solo, co.id, 'patch', `/api/members/${soloM!.id}`, { role: 'ADMIN' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('LAST_OWNER');
    expect((await membershipOf(solo, co.id))!.role).toBe('OWNER');

    const second = await member(co.id, 'OWNER');
    expect((await call(solo, co.id, 'patch', `/api/members/${soloM!.id}`, { role: 'ADMIN' })).status).toBe(200);
    const secondM = await membershipOf(second, co.id);
    expect((await call(second, co.id, 'patch', `/api/members/${secondM!.id}`, { role: 'VIEWER' })).body.error.code).toBe('LAST_OWNER');
  });

  it('removes a member: membership gone, department head and app owner cleared, audited', async () => {
    const { a, admin, viewer } = await twoCompanies('mem-remove');
    const dept = (await call(admin, a.id, 'post', '/api/departments', { name: 'Ops', headUserId: viewer.id })).body;
    expect(dept.headUserId).toBe(viewer.id);
    const owned = await withTenant(a.id, (db) => db.create(App, { name: 'Owned app', ownerUserId: viewer.id }));
    await User.updateOne({ _id: viewer.id }, { $set: { lastMerchantId: a.id } });
    const m = await membershipOf(viewer, a.id);

    expect((await call(admin, a.id, 'delete', `/api/members/${m!.id}`)).status).toBe(204);
    expect(await membershipOf(viewer, a.id)).toBeNull();
    expect(await departmentHead(a.id, dept.id)).toBeNull();
    expect((await withTenant(a.id, (db) => db.findById(App, owned.id)))!.ownerUserId).toBeNull();
    expect((await User.findById(viewer.id))!.lastMerchantId).toBeNull();
    expect((await call(viewer, a.id, 'get', '/api/merchant')).status).toBe(403);
    const [log] = await auditRows(a.id, 'member.remove');
    expect(log.meta).toMatchObject({ userId: viewer.id, changes: { role: { from: 'VIEWER', to: null } } });
  });

  it('remove: not yourself (USE_LEAVE), an owner only by an owner, wrong role 403, other company 404', async () => {
    const { a, b, owner, admin, finance, otherOwner } = await twoCompanies('mem-remove2');
    let res = await call(admin, a.id, 'delete', `/api/members/${(await membershipOf(admin, a.id))!.id}`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('USE_LEAVE');
    res = await call(admin, a.id, 'delete', `/api/members/${(await membershipOf(owner, a.id))!.id}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('OWNER_ONLY');
    expect((await call(finance, a.id, 'delete', `/api/members/${(await membershipOf(admin, a.id))!.id}`)).status).toBe(403);
    expect((await call(owner, a.id, 'delete', `/api/members/${(await membershipOf(otherOwner, b.id))!.id}`)).status).toBe(404);
    expect(await membershipOf(otherOwner, b.id)).not.toBeNull();
  });
});

// ================================================================ invites

describe('POST /api/invites/:id/resend and DELETE /api/invites/:id', () => {
  const invite = async (u: TUser, merchantId: string, email: string) => {
    const res = await call(u, merchantId, 'post', '/api/invites', { invites: [{ email, role: 'FINANCE' }] });
    expect(res.status).toBe(201);
    return res.body.results[0].inviteId as string;
  };
  const backdate = (merchantId: string, id: string) =>
    withTenant(merchantId, (db) =>
      Invite.collection.updateOne(db.scope({ _id: id }) as never, {
        $set: { updatedAt: new Date(Date.now() - 2 * 60 * 1000) },
      }),
    );

  it('resends with a fresh link and expiry (not twice within a minute), audited', async () => {
    const { a, admin } = await twoCompanies('inv-resend');
    const id = await invite(admin, a.id, 'resend.me@test.example');
    let res = await call(admin, a.id, 'post', `/api/invites/${id}/resend`);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RESENT_RECENTLY');

    await backdate(a.id, id);
    const before = await withTenant(a.id, (db) => db.findById(Invite, id).select('+tokenHash'));
    const sent = outbox.length;
    res = await call(admin, a.id, 'post', `/api/invites/${id}/resend`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, email: 'resend.me@test.example', status: 'INVITED' });
    const after = await withTenant(a.id, (db) => db.findById(Invite, id).select('+tokenHash'));
    expect(after!.tokenHash).not.toBe(before!.tokenHash); // the old link stops working
    expect(after!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6.9 * 86_400_000);
    expect(outbox.length).toBe(sent + 1);
    expect(outbox[outbox.length - 1].to).toBe('resend.me@test.example');
    expect(await auditRows(a.id, 'invite.resend')).toHaveLength(1);
  });

  it('cancels an invite; wrong role 403; other company 404; bad id 400', async () => {
    const { a, b, admin, finance, otherOwner } = await twoCompanies('inv-cancel');
    const id = await invite(admin, a.id, 'cancel.me@test.example');
    const otherId = await invite(otherOwner, b.id, 'theirs@test.example');
    await backdate(b.id, otherId);

    expect((await call(finance, a.id, 'post', `/api/invites/${id}/resend`)).status).toBe(403);
    expect((await call(finance, a.id, 'delete', `/api/invites/${id}`)).status).toBe(403);
    expect((await call(admin, a.id, 'post', `/api/invites/${otherId}/resend`)).status).toBe(404);
    expect((await call(admin, a.id, 'delete', `/api/invites/${otherId}`)).status).toBe(404);
    expect((await call(admin, a.id, 'delete', '/api/invites/123')).status).toBe(400);

    expect((await call(admin, a.id, 'delete', `/api/invites/${id}`)).status).toBe(204);
    expect((await withTenant(a.id, (db) => db.findById(Invite, id)))!.status).toBe('REVOKED');
    expect((await call(admin, a.id, 'delete', `/api/invites/${id}`)).status).toBe(404); // already gone
    expect((await withTenant(b.id, (db) => db.findById(Invite, otherId)))!.status).toBe('PENDING');
  });
});

// ================================================================ departments

describe('/api/departments', () => {
  it('creates with a cost centre (stored upper-case) and a head; audited', async () => {
    const { a, admin, finance } = await twoCompanies('dep-create');
    const res = await call(admin, a.id, 'post', '/api/departments', { name: 'Engineering', costCentre: 'eng-01', headUserId: finance.id });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'Engineering',
      costCentre: 'ENG-01',
      headUserId: finance.id,
      head: { id: finance.id, email: finance.email },
      people: 0,
      yearlySpend: { value: 0, formatted: '₹0' },
    });
    const [log] = await auditRows(a.id, 'department.create');
    expect(log.meta).toMatchObject({ item: 'Engineering', changes: { costCentre: { from: null, to: 'ENG-01' } } });
  });

  it('names and cost centres are unique ignoring case (409); bad cost centre / non-member head 400; wrong role 403', async () => {
    const { a, admin, finance, viewer, otherOwner } = await twoCompanies('dep-rules');
    expect((await call(admin, a.id, 'post', '/api/departments', { name: 'Sales', costCentre: 'SAL-1' })).status).toBe(201);

    let res = await call(admin, a.id, 'post', '/api/departments', { name: 'sales' });
    expect(res.status).toBe(409);
    expect(res.body.error.fields.name).toMatch(/already exists/);
    res = await call(admin, a.id, 'post', '/api/departments', { name: 'Field sales', costCentre: 'sal-1' });
    expect(res.status).toBe(409);
    expect(res.body.error.fields.costCentre).toMatch(/Sales already uses/);

    res = await call(admin, a.id, 'post', '/api/departments', { name: 'Legal', costCentre: '-bad cc-' });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.costCentre).toBeDefined();
    res = await call(admin, a.id, 'post', '/api/departments', { name: 'Legal', headUserId: otherOwner.id });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.headUserId).toBe('Choose a member of this company');
    expect((await call(admin, a.id, 'post', '/api/departments', { name: 'L' })).status).toBe(400);
    expect((await call(admin, a.id, 'post', '/api/departments', { name: 'Legal', merchantId: a.id })).status).toBe(400);

    expect((await call(finance, a.id, 'post', '/api/departments', { name: 'Legal' })).status).toBe(403);
    expect((await call(viewer, a.id, 'get', '/api/departments')).status).toBe(403);
  });

  it('lists people (active only) and yearly spend split by seats; another company sees none of it', async () => {
    const { a, b, admin, otherOwner } = await twoCompanies('dep-stats');
    const ids = await withTenant(a.id, async (db) => {
      const eng = await db.create(Department, { name: 'Eng' });
      const ops = await db.create(Department, { name: 'Ops' });
      const person = (name: string, departmentId: string | null, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE') =>
        db.create(Employee, { name, email: `${name}@stats.example`, departmentId, status });
      const e1 = await person('e1', eng.id); // one transaction: one query at a time
      const e2 = await person('e2', eng.id);
      const e3 = await person('e3', ops.id);
      const e4 = await person('e4', null);
      await person('e5', eng.id, 'INACTIVE');
      const live = await db.create(App, { name: 'Live', annualCost: 1200, status: 'ACTIVE' });
      const retired = await db.create(App, { name: 'Old', annualCost: 1000, status: 'RETIRED' });
      for (const e of [e1, e2, e3, e4]) await db.create(AppSeat, { appId: live.id, employeeId: e.id });
      await db.create(AppSeat, { appId: retired.id, employeeId: e1.id });
      return { eng: eng.id, ops: ops.id };
    });

    const res = await call(admin, a.id, 'get', '/api/departments?limit=1');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.nextCursor).toEqual(expect.any(String));
    const all = (await call(admin, a.id, 'get', '/api/departments')).body.items;
    const byId = Object.fromEntries(all.map((d: { id: string }) => [d.id, d]));
    expect(byId[ids.eng]).toMatchObject({ people: 2, yearlySpend: { value: 600, formatted: '₹600' } });
    expect(byId[ids.ops]).toMatchObject({ people: 1, yearlySpend: { value: 300, formatted: '₹300' } });

    const theirs = (await call(otherOwner, b.id, 'get', '/api/departments')).body;
    expect(theirs.items).toEqual([]);
    expect((await call(otherOwner, b.id, 'patch', `/api/departments/${ids.eng}`, { name: 'Hacked' })).status).toBe(404);
    expect((await call(otherOwner, b.id, 'delete', `/api/departments/${ids.eng}`)).status).toBe(404);
    expect((await call(admin, a.id, 'get', '/api/departments?limit=500')).status).toBe(400);
  });

  it('updates (only real changes audited, old -> new) and deletes (people become unassigned)', async () => {
    const { a, admin, finance } = await twoCompanies('dep-edit');
    const d = (await call(admin, a.id, 'post', '/api/departments', { name: 'Finance', costCentre: 'FIN' })).body;
    const person = await withTenant(a.id, (db) => db.create(Employee, { name: 'p', email: 'p@edit.example', departmentId: d.id }));

    let res = await call(admin, a.id, 'patch', `/api/departments/${d.id}`, { name: 'Finance', costCentre: '', headUserId: finance.id });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Finance', costCentre: null, headUserId: finance.id, people: 1 });
    const [log] = await auditRows(a.id, 'department.update');
    expect(log.meta).toMatchObject({ changes: { costCentre: { from: 'FIN', to: null }, headUserId: { from: null, to: finance.id } } });
    expect(Object.keys((log.meta as { changes: object }).changes)).not.toContain('name');
    expect((await call(admin, a.id, 'patch', `/api/departments/${d.id}`, {})).status).toBe(400);

    res = await call(admin, a.id, 'delete', `/api/departments/${d.id}`);
    expect(res.status).toBe(204);
    expect((await withTenant(a.id, (db) => db.findById(Employee, person.id)))!.departmentId).toBeNull();
    expect(await auditRows(a.id, 'department.delete')).toHaveLength(1);
    expect((await call(admin, a.id, 'delete', `/api/departments/${d.id}`)).status).toBe(404);
  });
});

// ================================================================ approval chain

describe('/api/approval-chain', () => {
  const steps = (appOwner: boolean, finance: boolean, procurement: boolean) => ({
    steps: [
      { role: 'APP_OWNER', on: appOwner },
      { role: 'FINANCE', on: finance },
      { role: 'PROCUREMENT', on: procurement },
    ],
  });

  it('reads the default, saves a change (audited old -> new), another company is untouched', async () => {
    const { a, b, admin, otherOwner } = await twoCompanies('chain');
    expect((await call(admin, a.id, 'get', '/api/approval-chain')).body).toEqual(steps(true, true, false));

    const res = await call(admin, a.id, 'put', '/api/approval-chain', steps(false, true, true));
    expect(res.status).toBe(200);
    expect(res.body).toEqual(steps(false, true, true));
    expect((await call(admin, a.id, 'get', '/api/approval-chain')).body).toEqual(steps(false, true, true));
    expect((await call(otherOwner, b.id, 'get', '/api/approval-chain')).body).toEqual(steps(true, true, false));
    const [log] = await auditRows(a.id, 'approval_chain.update');
    expect(log.meta).toMatchObject({ changes: { steps: { from: steps(true, true, false).steps, to: steps(false, true, true).steps } } });
  });

  it('a chain with every step off is rejected (422 CHAIN_EMPTY); bad shapes 400; wrong role 403; other company 403', async () => {
    const { a, admin, finance, otherOwner } = await twoCompanies('chain2');
    const res = await call(admin, a.id, 'put', '/api/approval-chain', steps(false, false, false));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CHAIN_EMPTY');
    expect((await call(admin, a.id, 'get', '/api/approval-chain')).body).toEqual(steps(true, true, false));

    const dup = { steps: [{ role: 'FINANCE', on: true }, { role: 'FINANCE', on: true }, { role: 'PROCUREMENT', on: true }] };
    expect((await call(admin, a.id, 'put', '/api/approval-chain', dup)).status).toBe(400);
    expect((await call(admin, a.id, 'put', '/api/approval-chain', { steps: [{ role: 'FINANCE', on: true }] })).status).toBe(400);
    expect((await call(admin, a.id, 'put', '/api/approval-chain', { steps: [{ role: 'CEO', on: true }] })).status).toBe(400);

    expect((await call(finance, a.id, 'put', '/api/approval-chain', steps(true, false, false))).status).toBe(403);
    expect((await call(finance, a.id, 'get', '/api/approval-chain')).status).toBe(403);
    expect((await call(otherOwner, a.id, 'put', '/api/approval-chain', steps(true, false, false))).status).toBe(403);
  });
});

// ================================================================ notification policy

describe('/api/merchant/notification-policy', () => {
  it('reads INSTANT by default, saves DAILY_9AM (audited), validates, guards role and company', async () => {
    const { a, b, admin, viewer, otherOwner } = await twoCompanies('notif');
    expect((await call(admin, a.id, 'get', '/api/merchant/notification-policy')).body).toEqual({ mode: 'INSTANT' });

    const res = await call(admin, a.id, 'put', '/api/merchant/notification-policy', { mode: 'DAILY_9AM' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ mode: 'DAILY_9AM' });
    const [log] = await auditRows(a.id, 'notification_policy.update');
    expect(log.meta).toMatchObject({ changes: { mode: { from: 'INSTANT', to: 'DAILY_9AM' } } });
    expect((await call(otherOwner, b.id, 'get', '/api/merchant/notification-policy')).body).toEqual({ mode: 'INSTANT' });

    const bad = await call(admin, a.id, 'put', '/api/merchant/notification-policy', { mode: 'HOURLY' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.mode).toBeDefined();
    expect((await call(viewer, a.id, 'put', '/api/merchant/notification-policy', { mode: 'IN_APP' })).status).toBe(403);
    expect((await call(otherOwner, a.id, 'put', '/api/merchant/notification-policy', { mode: 'IN_APP' })).status).toBe(403);
  });
});

// ================================================================ audit log

describe('/api/audit', () => {
  it('OWNER/ADMIN/FINANCE read it, filtered by type and dates; other roles 403; another company sees nothing', async () => {
    const { a, b, admin, finance, viewer, otherOwner } = await twoCompanies('audit');
    await call(admin, a.id, 'put', '/api/merchant/notification-policy', { mode: 'IN_APP' });
    await call(admin, a.id, 'post', '/api/departments', { name: 'Audit dept' });
    await writeAudit({ merchantId: a.id, actorId: admin.id, requestId: null }, 'saving.approve', 'Saving', null, 'Approved a saving');

    const res = await call(finance, a.id, 'get', '/api/audit');
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { action: string }) => i.action)).toEqual(['saving.approve', 'department.create', 'notification_policy.update']);
    expect(res.body.items[1]).toMatchObject({ type: 'SETTINGS', item: 'Audit dept', who: { id: admin.id, email: admin.email } });

    const approvals = (await call(finance, a.id, 'get', '/api/audit?type=APPROVAL')).body.items;
    expect(approvals.map((i: { action: string }) => i.action)).toEqual(['saving.approve']);
    expect((await call(finance, a.id, 'get', '/api/audit?type=SETTINGS&limit=1')).body).toMatchObject({ nextCursor: expect.any(String) });
    expect((await call(finance, a.id, 'get', '/api/audit?from=2001-01-01&to=2001-12-31')).body.items).toEqual([]);

    let bad = await call(finance, a.id, 'get', '/api/audit?from=2026-05-01&to=2026-04-01');
    expect(bad.status).toBe(400);
    bad = await call(finance, a.id, 'get', '/api/audit?type=EVERYTHING');
    expect(bad.status).toBe(400);
    expect((await call(viewer, a.id, 'get', '/api/audit')).status).toBe(403);

    const theirs = await call(otherOwner, b.id, 'get', '/api/audit');
    expect(theirs.body.items).toEqual([]);
  });

  it('exports CSV with the same filters', async () => {
    const { a, admin, finance, viewer } = await twoCompanies('audit-csv');
    await call(admin, a.id, 'post', '/api/departments', { name: '=HYPERLINK("x")' });
    const res = await call(finance, a.id, 'get', '/api/audit/export.csv?type=SETTINGS');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="audit-log-/);
    const lines = res.text.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toBe('When (UTC),Who,Email,Type,Action,What,Item,Changes');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('department.create');
    expect(lines[1]).toContain(`"'=HYPERLINK(""x"")"`); // a formula is defused
    expect((await call(viewer, a.id, 'get', '/api/audit/export.csv')).status).toBe(403);
    expect((await call(finance, a.id, 'get', '/api/audit/export.csv?from=nope')).status).toBe(400);
  });

  it('auditTypeOf groups actions', () => {
    expect(auditTypeOf('auth.sign_in')).toBe('SIGN_IN');
    expect(auditTypeOf('saving.implement')).toBe('EXECUTION');
    expect(auditTypeOf('approval_chain.update')).toBe('SETTINGS');
    expect(auditTypeOf('vendor.create')).toBe('OTHER');
  });
});

// ================================================================ danger zone

describe('DELETE /api/merchant (remove the company)', () => {
  it('needs the exact name (422 NAME_MISMATCH), the right role (403) and a body (400)', async () => {
    const { a, finance, admin, otherOwner } = await twoCompanies('danger-rules');
    let res = await call(admin, a.id, 'delete', '/api/merchant', { confirmName: a.name.toLowerCase() });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('NAME_MISMATCH');
    expect((await call(admin, a.id, 'delete', '/api/merchant', { confirmName: `${a.name} ` })).status).toBe(422);
    expect((await call(admin, a.id, 'delete', '/api/merchant', {})).status).toBe(400);
    expect((await call(finance, a.id, 'delete', '/api/merchant', { confirmName: a.name })).status).toBe(403);
    expect((await call(otherOwner, a.id, 'delete', '/api/merchant', { confirmName: a.name })).status).toBe(403);
    expect(await removedAt(a.id)).toBeNull();
  });

  it('soft-deletes: hidden from everyone at once, invites cancelled, restorable (with roles) for 30 days', async () => {
    const { a, b, owner, viewer, otherOwner } = await twoCompanies('danger');
    const platform = await createUser({ platform: true });
    userIds.push(platform.id);
    await call(owner, a.id, 'post', '/api/invites', { invites: [{ email: 'late@test.example', role: 'FINANCE' }] });
    await User.updateOne({ _id: viewer.id }, { $set: { lastMerchantId: a.id } });

    const res = await call(owner, a.id, 'delete', '/api/merchant', { confirmName: a.name });
    expect(res.status).toBe(200);
    const until = new Date(res.body.restoreUntil).getTime();
    expect(until - new Date(res.body.removedAt).getTime()).toBe(30 * 86_400_000);

    expect(await removedAt(a.id)).not.toBeNull();
    // Its memberships are set aside, so every existing access check refuses it
    expect(await Membership.countDocuments({ merchantId: a.id })).toBe(0);
    expect((await call(viewer, a.id, 'get', '/api/merchant')).status).toBe(403);
    expect((await call(owner, a.id, 'get', '/api/members')).status).toBe(403);
    const mine = await request(app).get('/api/me/memberships').set('Authorization', bearer(viewer));
    expect(JSON.stringify(mine.body)).not.toContain(a.id);
    expect((await User.findById(viewer.id))!.lastMerchantId).toBeNull();
    expect(await withTenant(a.id, (db) => db.count(Invite, { status: 'PENDING' }))).toBe(0);
    expect((await auditRows(a.id, 'merchant.remove'))[0].meta).toMatchObject({ item: a.name });
    expect((await call(otherOwner, b.id, 'get', '/api/merchant')).status).toBe(200); // others unaffected

    const restore = (id: string, u: TUser = platform) => request(app).post(`/api/platform/merchants/${id}/restore`).set('Authorization', bearer(u));
    expect((await restore(a.id, owner)).status).toBe(404); // staff routes are hidden from everyone else
    expect((await restore(b.id)).body.error.code).toBe('NOT_REMOVED');
    const back = await restore(a.id);
    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ id: a.id, deletedAt: null, members: 4 });
    expect(await removedAt(a.id)).toBeNull();
    expect((await call(viewer, a.id, 'get', '/api/merchant')).status).toBe(200);
    expect((await membershipOf(owner, a.id))!.role).toBe('OWNER'); // roles come back as they were
    expect((await membershipOf(viewer, a.id))!.role).toBe('VIEWER');
    expect((await restore(a.id)).body.error.code).toBe('NOT_REMOVED');

    // Past the 30 days it can't be restored
    expect((await call(owner, a.id, 'delete', '/api/merchant', { confirmName: a.name })).status).toBe(200);
    await setRemovedAt(a.id, new Date(Date.now() - 31 * 86_400_000));
    const late = await restore(a.id);
    expect(late.status).toBe(422);
    expect(late.body.error.code).toBe('RESTORE_EXPIRED');
  });

  it('the purge job deletes companies removed over 30 days ago, and only those', async () => {
    const old = await company('purge-old');
    const recent = await company('purge-recent');
    const owner = await member(old.id, 'OWNER');
    await withTenant(old.id, (db) => db.create(Department, { name: 'Gone soon' }));
    await call(owner, old.id, 'put', '/api/merchant/notification-policy', { mode: 'IN_APP' }); // leaves an audit row behind
    await setRemovedAt(old.id, new Date(Date.now() - 31 * 86_400_000));
    await setRemovedAt(recent.id, new Date(Date.now() - 5 * 86_400_000));

    const purged = await purgeRemovedCompanies();
    expect(purged).toContain(old.id);
    expect(purged).not.toContain(recent.id);
    expect(await Merchant.findById(old.id)).toBeNull();
    expect(await Merchant.findById(recent.id)).not.toBeNull();
    expect(await Membership.countDocuments({ merchantId: old.id })).toBe(0);
  });
});
