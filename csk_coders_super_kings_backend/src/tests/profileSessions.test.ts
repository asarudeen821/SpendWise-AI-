import crypto from 'crypto';
import request from 'supertest';
import app from '../app';
import { newRefreshToken, signAccessToken } from '../lib/auth';
import { Session } from '../models';
import { bearer, cleanup, closeDb, createUser } from './helpers';

type TUser = Awaited<ReturnType<typeof createUser>>;
const userIds: string[] = [];
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

async function device(user: TUser, values: Partial<{ userAgent: string; ip: string; lastSeenAt: Date; deviceLabel: string; revokedAt: Date }> = {}) {
  const s = await Session.create({ userId: user.id, refreshTokenHash: newRefreshToken().hash, ...values });
  return { session: s, auth: `Bearer ${signAccessToken(user.id, s.id)}` };
}
const mk = async () => {
  const u = await createUser();
  userIds.push(u.id);
  return u;
};
const currentSessionId = (user: TUser) => JSON.parse(Buffer.from(bearer(user).split('.')[1], 'base64url').toString()).sid as string;

afterAll(async () => {
  await cleanup([], userIds);
  await closeDb();
});

describe('GET /api/profile/sessions', () => {
  it('lists live sessions with device details; marks and lists the current one first; masks the IP', async () => {
    const user = await mk();
    const laptop = await device(user, { userAgent: CHROME_WIN, ip: '203.0.113.42', deviceLabel: 'Chrome on Windows' });
    await device(user, { lastSeenAt: new Date(Date.now() - 2 * 3600 * 1000) }); // idle too long: can't be used any more
    await device(user, { revokedAt: new Date() });

    const res = await request(app).get('/api/profile/sessions').set('Authorization', bearer(user));
    expect(res.status).toBe(200);
    expect(res.body.nextCursor).toBeNull();
    expect(res.body.items).toHaveLength(2);
    expect(res.body.items[0]).toMatchObject({ id: currentSessionId(user), current: true });
    expect(res.body.items[1]).toMatchObject({
      id: laptop.session.id, current: false, device: 'Chrome on Windows', browser: 'Chrome', os: 'Windows', city: null, ip: '203.0.113.x',
    });
    expect(new Date(res.body.items[1].lastSeen).toISOString()).toBe(res.body.items[1].lastSeen);
    expect(JSON.stringify(res.body)).not.toContain('refreshTokenHash');
  });

  it('pages with ?limit & cursor: this device on page 1 only, every other device exactly once', async () => {
    const user = await mk();
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      // distinct sign-in times, oldest first
      const d = await device(user, { userAgent: CHROME_WIN });
      await Session.collection.updateOne({ _id: d.session.id } as never, {
        $set: { createdAt: new Date(Date.now() - (10 - i) * 60_000) },
      });
      ids.push(d.session.id);
    }
    const get = (query: string) => request(app).get(`/api/profile/sessions${query}`).set('Authorization', bearer(user));

    const first = await get('?limit=2');
    expect(first.status).toBe(200);
    expect(first.body.items.map((s: { id: string }) => s.id)).toEqual([currentSessionId(user), ids[4], ids[3]]);
    expect(first.body.nextCursor).toEqual(expect.any(String));

    const second = await get(`?limit=2&cursor=${first.body.nextCursor}`);
    expect(second.body.items.map((s: { id: string }) => s.id)).toEqual([ids[2], ids[1]]); // no current device again
    const third = await get(`?limit=2&cursor=${second.body.nextCursor}`);
    expect(third.body.items.map((s: { id: string }) => s.id)).toEqual([ids[0]]);
    expect(third.body.nextCursor).toBeNull();

    // default limit is 25: everything on one page
    const all = await get('');
    expect(all.body.items).toHaveLength(6);
    expect(all.body.nextCursor).toBeNull();
  });

  it('400 for a bad limit, a forged cursor or an unknown query key', async () => {
    const user = await mk();
    const get = (query: string) => request(app).get(`/api/profile/sessions${query}`).set('Authorization', bearer(user));
    for (const q of ['?limit=0', '?limit=101', '?limit=abc', '?cursor=not-a-cursor', '?limt=5']) {
      const res = await get(q);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it("never shows another user's sessions; 401 signed out", async () => {
    const a = await mk();
    const b = await mk();
    const bDevice = await device(b);
    const res = await request(app).get('/api/profile/sessions').set('Authorization', bearer(a));
    expect(res.body.items.map((s: { id: string }) => s.id)).not.toContain(bDevice.session.id);
    expect((await request(app).get('/api/profile/sessions')).status).toBe(401);
  });
});

describe('DELETE /api/profile/sessions/:id', () => {
  it('signs out one other device at once; 404 for another user\'s session; 422 for this one; 400 for a bad id', async () => {
    const user = await mk();
    const phone = await device(user);
    const stranger = await mk();
    const theirs = await device(stranger);

    expect((await request(app).delete(`/api/profile/sessions/${phone.session.id}`).set('Authorization', bearer(user))).status).toBe(204);
    expect((await request(app).get('/api/profile').set('Authorization', phone.auth)).status).toBe(401);

    expect((await request(app).delete(`/api/profile/sessions/${theirs.session.id}`).set('Authorization', bearer(user))).status).toBe(404);
    expect((await request(app).get('/api/profile').set('Authorization', theirs.auth)).status).toBe(200); // untouched

    const self = await request(app).delete(`/api/profile/sessions/${currentSessionId(user)}`).set('Authorization', bearer(user));
    expect(self.status).toBe(422);
    expect(self.body.error.code).toBe('USE_SIGN_OUT');

    expect((await request(app).delete(`/api/profile/sessions/${crypto.randomUUID()}`).set('Authorization', bearer(user))).status).toBe(404);
    expect((await request(app).delete('/api/profile/sessions/nope').set('Authorization', bearer(user))).status).toBe(400);
  });
});

describe('DELETE /api/profile/sessions', () => {
  it('signs out every other device and keeps this one', async () => {
    const user = await mk();
    const a = await device(user);
    const b = await device(user);
    const res = await request(app).delete('/api/profile/sessions').set('Authorization', bearer(user));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ revoked: 2 });
    for (const d of [a, b]) expect((await request(app).get('/api/profile').set('Authorization', d.auth)).status).toBe(401);
    expect((await request(app).get('/api/profile').set('Authorization', bearer(user))).status).toBe(200);
    expect((await request(app).delete('/api/profile/sessions').set('Authorization', bearer(user))).body).toEqual({ revoked: 0 });
  });

  it('401 when signed out, and a signed-out device cannot sign others out', async () => {
    const user = await mk();
    const other = await device(user);
    expect((await request(app).delete('/api/profile/sessions')).status).toBe(401);
    expect((await request(app).delete(`/api/profile/sessions/${other.session.id}`)).status).toBe(401);

    // sign `other` out, then try to use it to end everything else
    await request(app).delete(`/api/profile/sessions/${other.session.id}`).set('Authorization', bearer(user));
    expect((await request(app).delete('/api/profile/sessions').set('Authorization', other.auth)).status).toBe(401);
    expect((await request(app).get('/api/profile').set('Authorization', bearer(user))).status).toBe(200);
  });
});
