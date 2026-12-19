import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { Notification } from '../models';
import type { Role } from '../models/Membership';
import { purgeNotifications } from '../worker/jobs/purgeNotifications';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
let ann: Awaited<ReturnType<typeof createUser>>;
let bob: Awaited<ReturnType<typeof createUser>>;
let novaUser: Awaited<ReturnType<typeof createUser>>;
const userIds: string[] = [];
const ids: Record<string, string> = {};

const as = (u: Awaited<ReturnType<typeof createUser>>, merchantId: string) => ({ Authorization: bearer(u), 'X-Merchant-Id': merchantId });
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

beforeAll(async () => {
  acme = await createCompany('notif-acme');
  nova = await createCompany('notif-nova');
  const mk = async (merchantId: string, role: Role) => {
    const u = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(u.id);
    return u;
  };
  ann = await mk(acme.id, 'ADMIN');
  bob = await mk(acme.id, 'VIEWER');
  novaUser = await mk(nova.id, 'ADMIN');
  const make = (userId: string, merchantId: string, type: string, title: string, createdAt: Date) =>
    withTenant(merchantId, async (db) => (await db.create(Notification, { userId, type, title, body: `${title} body`, link: '/approvals', createdAt })).id);
  ids.approval = await make(ann.id, acme.id, 'approval.waiting', 'Needs approval', daysAgo(0));
  ids.renewal = await make(ann.id, acme.id, 'renewal.reminder', 'Renewal soon', daysAgo(1));
  ids.exec = await make(ann.id, acme.id, 'execution.failed', 'Task failed', daysAgo(2));
  ids.system = await make(ann.id, acme.id, 'integration.needs_attention', 'Adobe needs attention', daysAgo(3));
  ids.bob = await make(bob.id, acme.id, 'saving.new', 'Bob only', daysAgo(0));
  ids.nova = await make(novaUser.id, nova.id, 'approval.waiting', 'Nova only', daysAgo(0));
  ids.old181 = await make(ann.id, acme.id, 'system.note', 'Old one', daysAgo(181));
  ids.old179 = await make(ann.id, acme.id, 'system.note', 'Recent enough', daysAgo(179));
});

afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('GET /api/notifications', () => {
  it("lists only the signed-in user's rows in this company, with category and unreadCount", async () => {
    const res = await request(app).get('/api/notifications').set(as(ann, acme.id));
    expect(res.status).toBe(200);
    const titles = res.body.items.map((i: { title: string }) => i.title);
    expect(titles).toEqual(['Needs approval', 'Renewal soon', 'Task failed', 'Adobe needs attention', 'Recent enough', 'Old one']);
    expect(res.body.items[0]).toMatchObject({ category: 'APPROVAL', type: 'approval.waiting', link: '/approvals', readAt: null });
    expect(res.body.unreadCount).toBe(6);
    expect(res.body.nextCursor).toBeNull();
    expect(titles).not.toContain('Bob only');
    expect(titles).not.toContain('Nova only');
  });

  it('filters by category; System also covers execution and security', async () => {
    const one = await request(app).get('/api/notifications?category=RENEWAL').set(as(ann, acme.id));
    expect(one.body.items.map((i: { title: string }) => i.title)).toEqual(['Renewal soon']);
    const system = await request(app).get('/api/notifications?category=system').set(as(ann, acme.id));
    expect(system.body.items.map((i: { category: string }) => i.category).sort()).toEqual(['EXECUTION', 'SYSTEM', 'SYSTEM', 'SYSTEM']);
    expect(system.body.unreadCount).toBe(6); // the whole inbox, not the filter
  });

  it('pages with a cursor', async () => {
    const first = await request(app).get('/api/notifications?limit=2').set(as(ann, acme.id));
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await request(app).get(`/api/notifications?limit=2&cursor=${first.body.nextCursor}`).set(as(ann, acme.id));
    expect(second.body.items.map((i: { title: string }) => i.title)).toEqual(['Task failed', 'Adobe needs attention']);
  });

  it('400 for a bad category, limit or cursor; 401 without a token', async () => {
    expect((await request(app).get('/api/notifications?category=nonsense').set(as(ann, acme.id))).status).toBe(400);
    expect((await request(app).get('/api/notifications?limit=500').set(as(ann, acme.id))).status).toBe(400);
    expect((await request(app).get('/api/notifications?cursor=bad').set(as(ann, acme.id))).status).toBe(400);
    expect((await request(app).get('/api/notifications')).status).toBe(401);
  });

  it('a company you are not in is 403', async () => {
    expect((await request(app).get('/api/notifications').set(as(novaUser, acme.id))).status).toBe(403);
  });
});

describe('POST /api/notifications/:id/read', () => {
  it('marks one read, lowers unreadCount, and reading again changes nothing', async () => {
    const res = await request(app).post(`/api/notifications/${ids.approval}/read`).set(as(ann, acme.id));
    expect(res.status).toBe(200);
    expect(res.body.unreadCount).toBe(5);
    const again = await request(app).post(`/api/notifications/${ids.approval}/read`).set(as(ann, acme.id));
    expect(again.body.unreadCount).toBe(5);
    const unread = await request(app).get('/api/notifications?unread=true').set(as(ann, acme.id));
    expect(unread.body.items.map((i: { id: string }) => i.id)).not.toContain(ids.approval);
  });

  it("another user's notification, or another company's, is 404; a bad id is 400", async () => {
    expect((await request(app).post(`/api/notifications/${ids.bob}/read`).set(as(ann, acme.id))).status).toBe(404);
    expect((await request(app).post(`/api/notifications/${ids.nova}/read`).set(as(ann, acme.id))).status).toBe(404);
    expect((await request(app).post('/api/notifications/not-an-id/read').set(as(ann, acme.id))).status).toBe(400);
  });
});

describe('read-all and unread', () => {
  it('read-all clears the count, and unread puts the same ones back', async () => {
    const all = await request(app).post('/api/notifications/read-all').set(as(ann, acme.id));
    expect(all.status).toBe(200);
    expect(all.body.ids).toHaveLength(5);
    expect((await request(app).get('/api/notifications').set(as(ann, acme.id))).body.unreadCount).toBe(0);
    expect((await request(app).get('/api/notifications').set(as(bob, acme.id))).body.unreadCount).toBe(1); // not Bob's
    const back = await request(app).post('/api/notifications/unread').set(as(ann, acme.id)).send({ ids: all.body.ids });
    expect(back.status).toBe(204);
    expect((await request(app).get('/api/notifications').set(as(ann, acme.id))).body.unreadCount).toBe(5);
  });
});

describe('purgeNotifications', () => {
  it('removes a 181-day-old row and keeps a 179-day-old one', async () => {
    const out = await purgeNotifications();
    expect(out.deleted).toBeGreaterThanOrEqual(1);
    await withTenant(acme.id, async (db) => {
      expect(await db.findById(Notification, ids.old181)).toBeNull();
      expect(await db.findById(Notification, ids.old179)).not.toBeNull();
    });
  });
});
