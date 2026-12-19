import request from 'supertest';
import app from '../app';
import { newRefreshToken, signAccessToken } from '../lib/auth';
import * as mailer from '../lib/mailer';
import { withTenant } from '../lib/tenant';
import { AuditLog, Session, User } from '../models';
import { PASSWORD, bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type TUser = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
const userIds: string[] = [];

/** Another signed-in device for the same user: its own session row and access token. */
async function otherDevice(user: TUser) {
  const s = await Session.create({ userId: user.id, refreshTokenHash: newRefreshToken().hash, deviceLabel: 'Firefox on Linux' });
  return { session: s, auth: `Bearer ${signAccessToken(user.id, s.id)}` };
}
const mkUser = async () => {
  const u = await createUser({ memberships: [{ merchantId: acme.id, role: 'VIEWER' }] });
  userIds.push(u.id);
  return u;
};
const change = (user: TUser, body: object) => request(app).post('/api/profile/password').set('Authorization', bearer(user)).send(body);
const login = (email: string, password: string) => request(app).post('/api/auth/login').send({ email, password });

beforeAll(async () => {
  acme = await createCompany('pwd');
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await cleanup([acme.id], userIds);
  await closeDb();
});

describe('POST /api/profile/password', () => {
  it('wrong current password: 422 WRONG_PASSWORD, nothing changes, no session is revoked', async () => {
    const user = await mkUser();
    const other = await otherDevice(user);
    const res = await change(user, { current: 'Nope@9999', new: 'Brand-new-1' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('WRONG_PASSWORD');
    expect((await login(user.email, PASSWORD)).status).toBe(200);
    expect((await login(user.email, 'Brand-new-1')).status).toBe(401);
    expect((await request(app).get('/api/profile').set('Authorization', other.auth)).status).toBe(200);
  });

  it('happy path: new password works, old does not, other devices are signed out, this one stays; audited; e-mailed', async () => {
    const user = await mkUser();
    const other = await otherDevice(user);
    const before = mailer.outbox.length;

    const res = await change(user, { current: PASSWORD, new: 'Fresh-pass-42' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ changed: true, otherSessionsRevoked: 1 });

    expect((await login(user.email, 'Fresh-pass-42')).status).toBe(200);
    expect((await login(user.email, PASSWORD)).status).toBe(401);
    expect((await request(app).get('/api/profile').set('Authorization', other.auth)).status).toBe(401);
    expect((await request(app).get('/api/profile').set('Authorization', bearer(user))).status).toBe(200);

    const logs = await withTenant(acme.id, (db) => db.find(AuditLog, { actorId: user.id, action: 'auth.password_changed' }));
    expect(logs).toHaveLength(1);
    expect(logs[0].meta).toEqual({ otherSessionsRevoked: 1 });
    expect(JSON.stringify(logs[0].meta)).not.toMatch(/Fresh-pass|Test@/);

    const mails = mailer.outbox.slice(before).filter((m) => m.to === user.email);
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toBe('Your SpendWise password was changed');
    expect(mails[0].text).toContain('signed you out on 1 other device');
  });

  it('400 for weak or invalid new passwords and unknown keys; nothing changes', async () => {
    const user = await mkUser();
    const cases: [object, string][] = [
      [{ current: PASSWORD, new: 'short1' }, 'new'],
      [{ current: PASSWORD, new: 'no-numbers-here' }, 'new'],
      [{ current: PASSWORD, new: PASSWORD }, 'new'], // same as now
      [{ current: PASSWORD, new: user.email }, 'new'], // the e-mail (has digits? not always: checked below too)
      [{ new: 'Brand-new-1' }, 'current'], // has a password, so current is required
      [{ current: PASSWORD, new: 'Brand-new-1', logoutOthers: false }, 'body'],
    ];
    for (const [body, field] of cases) {
      const res = await change(user, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(Object.keys(res.body.error.fields)).toContain(field);
    }
    expect((await login(user.email, PASSWORD)).status).toBe(200);
  });

  it('an SSO-only account (no password) sets its first one without `current`; sending `current` is a 400', async () => {
    const user = await mkUser();
    await User.updateOne({ _id: user.id }, { $set: { passwordHash: null } });
    expect((await change(user, { current: 'whatever1', new: 'First-pass-1' })).status).toBe(400);

    const before = mailer.outbox.length;
    const res = await change(user, { new: 'First-pass-1' });
    expect(res.status).toBe(200);
    expect((await login(user.email, 'First-pass-1')).status).toBe(200);
    expect(mailer.outbox.slice(before).find((m) => m.to === user.email)?.subject).toBe('A password was set on your SpendWise account');
  });

  it('a failing mailer does not undo the change', async () => {
    const user = await mkUser();
    jest.spyOn(mailer, 'sendMail').mockRejectedValue(new Error('smtp down'));
    expect((await change(user, { current: PASSWORD, new: 'Still-works-9' })).status).toBe(200);
    expect((await login(user.email, 'Still-works-9')).status).toBe(200);
  });

  it('401 signed out', async () => {
    expect((await request(app).post('/api/profile/password').send({ current: PASSWORD, new: 'Brand-new-1' })).status).toBe(401);
  });
});
