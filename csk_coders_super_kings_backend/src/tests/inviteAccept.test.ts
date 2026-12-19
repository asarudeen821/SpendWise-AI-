import request from 'supertest';
import app from '../app';
import { outbox } from '../lib/mailer';
import { withTenant } from '../lib/tenant';
import { AuditLog, Invite, Membership, User } from '../models';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

let acme: Awaited<ReturnType<typeof createCompany>>;
let admin: Awaited<ReturnType<typeof createUser>>;
const userIds: string[] = [];
const extraEmails: string[] = [];

const as = (u: Awaited<ReturnType<typeof createUser>>) => ({ Authorization: bearer(u), 'X-Merchant-Id': acme.id });
const tag = () => Math.random().toString(16).slice(2, 10);

/** Invite through the real endpoint and pull the token out of the "email". */
async function invite(email: string, role: 'FINANCE' | 'APP_OWNER' | 'PROCUREMENT' = 'FINANCE') {
  const res = await request(app).post('/api/invites').set(as(admin)).send({ invites: [{ email, role }] });
  expect(res.status).toBe(201);
  const mail = [...outbox].reverse().find((m) => m.to === email)!;
  return /\/invite\/([\w-]+)/.exec(mail.text)![1];
}

beforeAll(async () => {
  acme = await createCompany('acme');
  admin = await createUser({ memberships: [{ merchantId: acme.id, role: 'ADMIN' }] });
  await User.updateOne({ _id: admin.id }, { $set: { name: 'Priya Admin' } });
  userIds.push(admin.id);
});

afterAll(async () => {
  await cleanup([acme.id], userIds);
  await User.deleteMany({ email: { $in: extraEmails } });
  await closeDb();
});

describe('GET /api/invites/:token', () => {
  it('shows the company, inviter, role and email without signing in', async () => {
    const email = `new-${tag()}@example.com`;
    const token = await invite(email, 'APP_OWNER');
    const res = await request(app).get(`/api/invites/${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      companyName: 'Test acme',
      logoUrl: null,
      inviterName: 'Priya Admin',
      role: 'APP_OWNER',
      email,
      status: 'PENDING',
      hasAccount: false,
    });
  });

  it('says hasAccount for an existing user; 404 for an unknown token, 400 for a malformed one', async () => {
    const u = await createUser();
    userIds.push(u.id);
    const token = await invite(u.email);
    expect((await request(app).get(`/api/invites/${token}`)).body.hasAccount).toBe(true);

    expect((await request(app).get(`/api/invites/${'x'.repeat(43)}`)).status).toBe(404);
    expect((await request(app).get('/api/invites/short')).status).toBe(400);
  });
});

describe('POST /api/invites/:token/accept', () => {
  it('new person: creates the account from name + password, joins, and is signed in', async () => {
    const email = `join-${tag()}@example.com`;
    extraEmails.push(email);
    const token = await invite(email, 'PROCUREMENT');
    const res = await request(app).post(`/api/invites/${token}/accept`).send({ fullName: 'Asha Rao', password: 'Welcome1234' });
    expect(res.status).toBe(201);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.company).toMatchObject({ name: 'Test acme' });
    expect(res.body.role).toBe('PROCUREMENT');
    expect([res.headers['set-cookie']].flat().join(';')).toContain('sw_refresh=');
    const user = await User.findOne({ email });
    expect(await Membership.findOne({ userId: user!.id, merchantId: acme.id, role: 'PROCUREMENT' })).not.toBeNull();
    expect(await AuditLog.countDocuments({ merchantId: acme.id, action: 'invite.accept' })).toBeGreaterThan(0);
    expect(JSON.stringify(res.body)).not.toContain('Welcome1234');

    // a second click is refused
    const again = await request(app).post(`/api/invites/${token}/accept`).send({ fullName: 'Asha Rao', password: 'Welcome1234' });
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('INVITE_USED');
  });

  it('new person: 400 without a name or a strong password', async () => {
    const email = `val-${tag()}@example.com`;
    const token = await invite(email);
    const none = await request(app).post(`/api/invites/${token}/accept`).send({});
    expect(none.status).toBe(400);
    expect(Object.keys(none.body.error.fields)).toEqual(expect.arrayContaining(['fullName', 'password']));
    const weak = await request(app).post(`/api/invites/${token}/accept`).send({ fullName: 'A', password: 'short' });
    expect(weak.status).toBe(400);
    expect(await User.findOne({ email })).toBeNull();
  });

  it('existing account, signed out: 401 SIGN_IN_REQUIRED; signed in as them: joins with one click', async () => {
    const u = await createUser();
    userIds.push(u.id);
    const token = await invite(u.email, 'FINANCE');
    const out = await request(app).post(`/api/invites/${token}/accept`).send({});
    expect(out.status).toBe(401);
    expect(out.body.error.code).toBe('SIGN_IN_REQUIRED');

    const ok = await request(app).post(`/api/invites/${token}/accept`).set('Authorization', bearer(u)).send({});
    expect(ok.status).toBe(200);
    expect(ok.body.company.slug).toBe(acme.slug);
    expect(ok.body.memberships.map((m: { slug: string }) => m.slug)).toContain(acme.slug);
    expect((await User.findById(u.id))!.lastMerchantId).toBe(acme.id);
  });

  it('403 INVITE_WRONG_ACCOUNT when signed in as someone else, and nothing changes', async () => {
    const invitee = `target-${tag()}@example.com`;
    const token = await invite(invitee);
    const other = await createUser();
    userIds.push(other.id);
    const res = await request(app).post(`/api/invites/${token}/accept`).set('Authorization', bearer(other)).send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INVITE_WRONG_ACCOUNT');
    expect(await Membership.countDocuments({ userId: other.id, merchantId: acme.id })).toBe(0);
    expect((await request(app).get(`/api/invites/${token}`)).body.status).toBe('PENDING');
  });

  it('422 INVITE_EXPIRED for a lapsed invite; 404 for an unknown token; tenant scope keeps invites private', async () => {
    const email = `late-${tag()}@example.com`;
    const token = await invite(email);
    await withTenant(acme.id, (db) => db.updateMany(Invite, { email }, { $set: { expiresAt: new Date(Date.now() - 86_400_000) } }));

    const res = await request(app).post(`/api/invites/${token}/accept`).send({ fullName: 'Late Joiner', password: 'Welcome1234' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVITE_EXPIRED');
    expect((await request(app).get(`/api/invites/${token}`)).body.status).toBe('EXPIRED');
    expect((await request(app).post(`/api/invites/${'y'.repeat(43)}/accept`).send({})).status).toBe(404);
    // Tenant-scoped reads for another company cannot see this invite
    expect(await withTenant('00000000-0000-0000-0000-000000000000', (db) => db.count(Invite, { email }))).toBe(0);
  });
});
