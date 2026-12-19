import { generateSync } from 'otplib';
import sharp from 'sharp';
import request from 'supertest';
import app from '../app';
import { PALETTE } from '../lib/avatar';
import { withTenant } from '../lib/tenant';
import { AuditLog, User, UserAvatar } from '../models';
import { PASSWORD, bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type TUser = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
let kavya: TUser; // FINANCE in Acme
let novaOnly: TUser; // ADMIN in Nova
const userIds: string[] = [];

const as = (u: TUser) => ({ Authorization: bearer(u) });
const audits = (u: TUser, action: string) =>
  withTenant(acme.id, (db) => db.find(AuditLog, { actorId: u.id, action }).sort({ createdAt: 1 }));
const png = (w = 400, h = 300) =>
  sharp({ create: { width: w, height: h, channels: 3, background: '#3366cc' } }).png().toBuffer();

beforeAll(async () => {
  acme = await createCompany('prof-acme');
  nova = await createCompany('prof-nova');
  kavya = await createUser({ memberships: [{ merchantId: acme.id, role: 'FINANCE' }] });
  novaOnly = await createUser({ memberships: [{ merchantId: nova.id, role: 'ADMIN' }] });
  userIds.push(kavya.id, novaOnly.id);
  await User.updateOne({ _id: kavya.id }, { $set: { name: 'Kavya Rao' } });
});
afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('GET /api/profile', () => {
  it('returns the signed-in user, their avatar, sign-in methods and only their own companies', async () => {
    const res = await request(app).get('/api/profile').set(as(kavya));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: kavya.id, name: 'Kavya Rao', email: kavya.email, jobTitle: null, phone: null, language: 'en',
      avatar: { kind: 'INITIALS', initials: 'KR', colour: expect.stringMatching(/^#[0-9A-F]{6}$/) },
      twoFactorOn: false, hasPassword: true, providers: [],
    });
    expect(PALETTE).toContain(res.body.avatar.colour);
    expect(res.body.companies.map((c: { merchantId: string }) => c.merchantId)).toEqual([acme.id]); // never Nova
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|totpSecret|\$2[aby]\$/);
  });

  it('401 when signed out; no company header needed', async () => {
    expect((await request(app).get('/api/profile')).status).toBe(401);
  });
});

describe('PATCH /api/profile', () => {
  it('updates fields, normalises the phone, clears with null; audits field names only', async () => {
    const res = await request(app).patch('/api/profile').set(as(kavya))
      .send({ name: '  Kavya R  ', jobTitle: 'Finance lead', phone: '+91 98765-43210', language: 'hi' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Kavya R', jobTitle: 'Finance lead', phone: '+919876543210', language: 'hi' });

    const cleared = await request(app).patch('/api/profile').set(as(kavya)).send({ jobTitle: null, phone: '' });
    expect(cleared.body).toMatchObject({ jobTitle: null, phone: null });

    const logs = await audits(kavya, 'profile.update');
    expect(logs[0].meta).toEqual({ fields: ['name', 'jobTitle', 'phone', 'language'] });
    expect(JSON.stringify(logs.map((l) => l.meta))).not.toContain('98765');
    await User.updateOne({ _id: kavya.id }, { $set: { name: 'Kavya Rao' } });
  });

  it('400 for an empty body, a bad phone, a bad language, a long name, unknown keys (email is not editable here)', async () => {
    for (const body of [{}, { phone: '98765' }, { phone: '+0123' }, { language: 'xx' }, { name: 'x'.repeat(101) }, { name: '' }, { email: 'new@x.example' }]) {
      const res = await request(app).patch('/api/profile').set(as(kavya)).send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it("only ever changes the caller's own row", async () => {
    await request(app).patch('/api/profile').set(as(novaOnly)).send({ jobTitle: 'Nova ops' });
    expect((await User.findById(kavya.id))!.jobTitle).toBeNull();
  });
});

describe('POST /api/profile/avatar', () => {
  it('a photo is cropped to 256x256 WebP and served publicly; a new upload retires the old URL', async () => {
    const res = await request(app).post('/api/profile/avatar').set(as(kavya))
      .attach('photo', await png(800, 400), { filename: 'me.png', contentType: 'image/png' });
    expect(res.status).toBe(200);
    expect(res.body.avatar).toEqual({ kind: 'PHOTO', url: expect.stringMatching(/\/api\/avatars\/[0-9a-f-]{36}\.webp$/) });

    const path = new URL(res.body.avatar.url).pathname;
    const img = await request(app).get(path); // no Authorization: <img> can't send one
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/webp');
    expect(img.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(img.headers['cache-control']).toContain('immutable');
    const meta = await sharp(img.body).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 256, 256]);
    expect(meta.exif).toBeUndefined();

    const again = await request(app).post('/api/profile/avatar').set(as(kavya))
      .attach('photo', await png(), { filename: 'me2.png', contentType: 'image/png' });
    expect(again.body.avatar.url).not.toBe(res.body.avatar.url);
    expect((await request(app).get(path)).status).toBe(404);
    expect(await UserAvatar.countDocuments({ userId: kavya.id })).toBe(1);
    expect((await audits(kavya, 'profile.avatar_photo')).length).toBe(2);
  });

  it('initials + palette colour replace the photo', async () => {
    const res = await request(app).post('/api/profile/avatar').set(as(kavya)).send({ initials: 'kr', colour: PALETTE[2].toLowerCase() });
    expect(res.status).toBe(200);
    expect(res.body.avatar).toEqual({ kind: 'INITIALS', initials: 'KR', colour: PALETTE[2] });
    expect(await UserAvatar.countDocuments({ userId: kavya.id })).toBe(0);
    expect((await request(app).get('/api/profile').set(as(kavya))).body.avatar.initials).toBe('KR');
  });

  it('400: 4 letters, digits, a colour not in the palette, a renamed text file, a GIF, an empty multipart', async () => {
    const bad: request.Test[] = [
      request(app).post('/api/profile/avatar').set(as(kavya)).send({ initials: 'ABCD', colour: PALETTE[0] }),
      request(app).post('/api/profile/avatar').set(as(kavya)).send({ initials: 'A1', colour: PALETTE[0] }),
      request(app).post('/api/profile/avatar').set(as(kavya)).send({ initials: 'AB', colour: '#123456' }),
      request(app).post('/api/profile/avatar').set(as(kavya)).attach('photo', Buffer.from('not an image'), { filename: 'x.png', contentType: 'image/png' }),
      request(app).post('/api/profile/avatar').set(as(kavya)).attach('photo', Buffer.from('GIF89a....'), { filename: 'x.gif', contentType: 'image/gif' }),
      request(app).post('/api/profile/avatar').set(as(kavya)).field('initials', 'AB'),
    ];
    for (const r of bad) {
      const res = await r;
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('401 signed out; unknown avatar id 404; malformed id 400', async () => {
    expect((await request(app).post('/api/profile/avatar').send({ initials: 'A', colour: PALETTE[0] })).status).toBe(401);
    expect((await request(app).get('/api/avatars/00000000-0000-4000-8000-000000000000.webp')).status).toBe(404);
    expect((await request(app).get('/api/avatars/nope.webp')).status).toBe(400);
  });
});

describe('POST /api/profile/2fa/*', () => {
  it('setup returns a QR SVG; enable gives 10 codes; disable needs only the right password', async () => {
    const user = await createUser({ memberships: [{ merchantId: acme.id, role: 'VIEWER' }] });
    userIds.push(user.id);

    const setup = await request(app).post('/api/profile/2fa/setup').set(as(user));
    expect(setup.status).toBe(200);
    expect(setup.body.qrSvg).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
    expect(setup.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);

    const code = generateSync({ secret: setup.body.secret, strategy: 'totp' });
    const enable = await request(app).post('/api/profile/2fa/enable').set(as(user)).send({ code });
    expect(enable.status).toBe(200);
    expect(enable.body.backupCodes).toHaveLength(10);

    // the old endpoint still insists on a code as well
    expect((await request(app).post('/api/auth/2fa/disable').set(as(user)).send({ password: PASSWORD })).status).toBe(400);

    const wrong = await request(app).post('/api/profile/2fa/disable').set(as(user)).send({ password: 'Wrong@1234' });
    expect(wrong.status).toBe(422);
    expect(wrong.body.error.code).toBe('WRONG_PASSWORD');

    const codes = await request(app).post('/api/profile/2fa/backup-codes').set(as(user)).send({ password: PASSWORD });
    expect(codes.body.backupCodes).toHaveLength(10);

    const off = await request(app).post('/api/profile/2fa/disable').set(as(user)).send({ password: PASSWORD });
    expect(off.status).toBe(200);
    expect(off.body).toEqual({ twoFactorOn: false });
    expect((await request(app).post('/api/profile/2fa/disable').set(as(user)).send({})).status).toBe(400);
  });

  it('refusals: bad or wrong code, setup while on, wrong password for new codes, already off', async () => {
    const user = await createUser({ memberships: [{ merchantId: acme.id, role: 'VIEWER' }] });
    userIds.push(user.id);
    const post = (path: string, body: object = {}) => request(app).post(`/api/profile/2fa/${path}`).set(as(user)).send(body);

    // enable before setup; malformed code; unknown key
    expect((await post('enable', { code: '123456' })).body.error.code).toBe('SETUP_NOT_STARTED');
    expect((await post('enable', { code: '12ab56' })).status).toBe(400);
    expect((await post('enable', { code: '123456', extra: 1 })).status).toBe(400);

    const { secret } = (await post('setup')).body as { secret: string };
    const wrongCode = await post('enable', { code: generateSync({ secret, strategy: 'totp' }) === '000000' ? '111111' : '000000' });
    expect(wrongCode.status).toBe(422);
    expect(wrongCode.body.error.code).toBe('INVALID_CODE');
    expect((await User.findById(user.id))!.twoFactorOn).toBe(false);

    expect((await post('enable', { code: generateSync({ secret, strategy: 'totp' }) })).status).toBe(200);
    expect((await post('setup')).status).toBe(409); // already on

    const wrongPw = await post('backup-codes', { password: 'Wrong@1234' });
    expect(wrongPw.status).toBe(422);
    expect(wrongPw.body.error.code).toBe('WRONG_PASSWORD');
    expect((await post('backup-codes', {})).status).toBe(400);
    expect((await User.findById(user.id))!.twoFactorOn).toBe(true); // nothing changed

    expect((await post('disable', { password: PASSWORD })).status).toBe(200);
    const again = await post('disable', { password: PASSWORD });
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('TWO_FACTOR_OFF');
    expect((await post('backup-codes', { password: PASSWORD })).body.error.code).toBe('TWO_FACTOR_OFF');
  });

  it('a Google/Microsoft-only account (no password) is told to set one first; 401 signed out', async () => {
    const user = await createUser({ twoFactorOn: true, memberships: [{ merchantId: acme.id, role: 'VIEWER' }] });
    userIds.push(user.id);
    await User.updateOne({ _id: user.id }, { $set: { passwordHash: null } });
    for (const path of ['disable', 'backup-codes']) {
      const res = await request(app).post(`/api/profile/2fa/${path}`).set(as(user)).send({ password: 'anything1' });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('PASSWORD_NOT_SET');
    }
    for (const path of ['setup', 'enable', 'disable', 'backup-codes']) {
      expect((await request(app).post(`/api/profile/2fa/${path}`).send({})).status).toBe(401);
    }
  });
});
