import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { AssistantMessage, AuditLog } from '../models';
import type { Role } from '../models/Membership';
import { makeConversation } from './assistantFixtures';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const u = {} as Record<'me' | 'colleague' | 'novaAdmin', User>;
const userIds: string[] = [];
let mine: Awaited<ReturnType<typeof makeConversation>>;
let theirs: Awaited<ReturnType<typeof makeConversation>>;
let novaOne: Awaited<ReturnType<typeof makeConversation>>;

const send = (user: User, body: object, merchantId = acme.id) =>
  request(app).post('/api/assistant/feedback').set({ Authorization: bearer(user), 'X-Merchant-Id': merchantId }).send(body);
const helpfulOf = (id: string, merchantId = acme.id) =>
  withTenant(merchantId, async (db) => (await db.findById(AssistantMessage, id))?.helpful);

beforeAll(async () => {
  acme = await createCompany('fb-acme');
  nova = await createCompany('fb-nova');
  const mk = async (memberships: { merchantId: string; role: Role }[]) => {
    const x = await createUser({ memberships });
    userIds.push(x.id);
    return x;
  };
  u.me = await mk([{ merchantId: acme.id, role: 'APP_OWNER' }]);
  u.colleague = await mk([{ merchantId: acme.id, role: 'OWNER' }]);
  u.novaAdmin = await mk([{ merchantId: nova.id, role: 'ADMIN' }]);
  mine = await makeConversation(acme.id, u.me.id);
  theirs = await makeConversation(acme.id, u.colleague.id);
  novaOne = await makeConversation(nova.id, u.novaAdmin.id);
});
afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('POST /api/assistant/feedback', () => {
  it('saves yes / no and clears it with null (Undo), auditing each change', async () => {
    expect((await send(u.me, { messageId: mine.answer.id, helpful: true })).status).toBe(204);
    expect(await helpfulOf(mine.answer.id)).toBe(true);
    expect((await send(u.me, { messageId: mine.answer.id, helpful: false })).status).toBe(204);
    expect(await helpfulOf(mine.answer.id)).toBe(false);
    expect((await send(u.me, { messageId: mine.answer.id, helpful: null })).status).toBe(204);
    expect(await helpfulOf(mine.answer.id)).toBeNull();

    const audits = await withTenant(acme.id, (db) =>
      db.find(AuditLog, { entityId: mine.answer.id }).sort({ createdAt: 1 }));
    expect(audits.map((a) => a.action)).toEqual(['assistant.feedback', 'assistant.feedback', 'assistant.feedback']);
    expect(audits.map((a) => a.meta)).toEqual([
      expect.objectContaining({ before: null, after: true }),
      expect.objectContaining({ before: true, after: false }),
      expect.objectContaining({ before: false, after: null }),
    ]);
  });

  it("404 for a colleague's answer or another company's (RLS)", async () => {
    expect((await send(u.me, { messageId: theirs.answer.id, helpful: true })).status).toBe(404);
    expect((await send(u.me, { messageId: novaOne.answer.id, helpful: true })).status).toBe(404);
    expect(await helpfulOf(theirs.answer.id)).toBeNull();
    expect(await helpfulOf(novaOne.answer.id, nova.id)).toBeNull();
  });

  it('422 NOT_AN_ANSWER for a question', async () => {
    const res = await send(u.me, { messageId: mine.question.id, helpful: true });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('NOT_AN_ANSWER');
  });

  it('400 for a bad id, a missing or non-boolean helpful, unknown keys; 401 / 403', async () => {
    for (const body of [
      { messageId: 'x', helpful: true },
      { messageId: mine.answer.id },
      { messageId: mine.answer.id, helpful: 'yes' },
      { messageId: mine.answer.id, helpful: true, userId: u.colleague.id },
    ]) {
      expect((await send(u.me, body)).status).toBe(400);
    }
    expect((await request(app).post('/api/assistant/feedback').set('X-Merchant-Id', acme.id).send({})).status).toBe(401);
    expect((await send(u.novaAdmin, { messageId: mine.answer.id, helpful: true })).status).toBe(403);
  });
});
