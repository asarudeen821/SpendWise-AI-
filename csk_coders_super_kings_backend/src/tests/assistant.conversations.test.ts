import request from 'supertest';
import app from '../app';
import type { Role } from '../models/Membership';
import { makeConversation } from './assistantFixtures';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const u = {} as Record<'me' | 'colleague' | 'novaAdmin' | 'platform', User>;
const userIds: string[] = [];

const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const get = (path: string, user: User, merchantId = acme.id) =>
  request(app).get(`/api/assistant/conversations${path}`).set(as(user, merchantId));

let mine: Awaited<ReturnType<typeof makeConversation>>;
let older: Awaited<ReturnType<typeof makeConversation>>;
let colleagues: Awaited<ReturnType<typeof makeConversation>>;
let novaOne: Awaited<ReturnType<typeof makeConversation>>;

beforeAll(async () => {
  acme = await createCompany('conv-acme');
  nova = await createCompany('conv-nova');
  const mk = async (memberships: { merchantId: string; role: Role }[], platform = false) => {
    const x = await createUser({ memberships, platform });
    userIds.push(x.id);
    return x;
  };
  u.me = await mk([{ merchantId: acme.id, role: 'VIEWER' }, { merchantId: nova.id, role: 'VIEWER' }]);
  u.colleague = await mk([{ merchantId: acme.id, role: 'ADMIN' }]);
  u.novaAdmin = await mk([{ merchantId: nova.id, role: 'ADMIN' }]);
  u.platform = await mk([], true);
  older = await makeConversation(acme.id, u.me.id, 'Older question');
  mine = await makeConversation(acme.id, u.me.id, 'Who left but still has seats?');
  colleagues = await makeConversation(acme.id, u.colleague.id, 'Colleague question');
  novaOne = await makeConversation(nova.id, u.me.id, 'Nova question');
});
afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('GET /api/assistant/conversations', () => {
  it("lists only this person's conversations in this company, newest first", async () => {
    const res = await get('', u.me);
    expect(res.status).toBe(200);
    expect(res.body.items.map((c: { id: string }) => c.id)).toEqual([mine.conversation.id, older.conversation.id]);
    expect(res.body.items[0]).toEqual({ id: mine.conversation.id, title: 'Who left but still has seats?', updatedAt: expect.any(String) });
    expect(res.body.nextCursor).toBeNull();
  });

  it("another company's conversations stay invisible (RLS), even for the same person", async () => {
    const inNova = await get('', u.me, nova.id);
    expect(inNova.body.items.map((c: { id: string }) => c.id)).toEqual([novaOne.conversation.id]);
    const colleague = await get('', u.colleague);
    expect(colleague.body.items.map((c: { id: string }) => c.id)).toEqual([colleagues.conversation.id]);
  });

  it('paginates with limit and cursor', async () => {
    const first = await get('?limit=1', u.me);
    expect(first.body.items).toHaveLength(1);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await get(`?limit=1&cursor=${first.body.nextCursor}`, u.me);
    expect(second.body.items.map((c: { id: string }) => c.id)).toEqual([older.conversation.id]);
    expect(second.body.nextCursor).toBeNull();
  });

  it('400 for a bad limit or cursor; 401 / 403', async () => {
    expect((await get('?limit=0', u.me)).status).toBe(400);
    expect((await get('?limit=101', u.me)).status).toBe(400);
    expect((await get('?cursor=garbage', u.me)).status).toBe(400);
    expect((await request(app).get('/api/assistant/conversations').set('X-Merchant-Id', acme.id)).status).toBe(401);
    expect((await get('', u.novaAdmin)).status).toBe(403);
    expect((await get('', u.platform)).status).toBe(403);
  });
});

describe('GET /api/assistant/conversations/:id', () => {
  it('returns the messages with their answer details', async () => {
    const res = await get(`/${mine.conversation.id}`, u.me);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: mine.conversation.id, title: 'Who left but still has seats?' });
    expect(res.body.messages).toEqual([
      expect.objectContaining({ id: mine.question.id, role: 'user', text: 'Who left but still has seats?', table: null, sources: [] }),
      expect.objectContaining({
        id: mine.answer.id, role: 'assistant', text: 'An earlier answer.', helpful: null, table: null,
        sources: [{ label: 'See overview', href: '/m/x/overview' }], suggestions: [], basis: null,
      }),
    ]);
  });

  it("404 for a colleague's conversation or another company's; 400 for a bad id", async () => {
    expect((await get(`/${colleagues.conversation.id}`, u.me)).status).toBe(404);
    expect((await get(`/${novaOne.conversation.id}`, u.me)).status).toBe(404); // asked from Acme
    expect((await get(`/${novaOne.conversation.id}`, u.novaAdmin, nova.id)).status).toBe(404); // not theirs
    expect((await get('/not-a-uuid', u.me)).status).toBe(400);
  });
});
