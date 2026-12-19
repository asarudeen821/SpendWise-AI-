import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app';
import { env } from '../config/env';
import { withTenant } from '../lib/tenant';
import { AssistantConversation, AssistantMessage, AuditLog } from '../models';
import type { Role } from '../models/Membership';
import { makeConversation, parseSse, seedAssistantCompany, textOf } from './assistantFixtures';
import { startFakeLlm } from './fakeLlm';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
let fake: Awaited<ReturnType<typeof startFakeLlm>>;
const u = {} as Record<'admin' | 'viewer' | 'colleague' | 'both' | 'novaOnly' | 'platform', User>;
const userIds: string[] = [];
const saved = { ...env };

const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const ask = (user: User, body: object, merchantId = acme.id) =>
  request(app).post('/api/assistant/ask').set(as(user, merchantId)).send(body);

const useModels = (gemini: boolean, groq: boolean) =>
  Object.assign(env, {
    GEMINI_API_KEY: gemini ? 'test-gemini-key' : undefined,
    GROQ_API_KEY: groq ? 'test-groq-key' : undefined,
  });

/** The function results the model was sent, across all recorded requests. */
const toolResultsSent = () =>
  fake.requests.flatMap((r) =>
    r.provider === 'gemini'
      ? ((r.body.contents as { parts: { functionResponse?: { response: unknown } }[] }[]) ?? [])
          .flatMap((c) => c.parts)
          .filter((p) => p.functionResponse)
          .map((p) => p.functionResponse!.response)
      : ((r.body.messages as { role: string; content: string }[]) ?? []).filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content)),
  );

beforeAll(async () => {
  fake = await startFakeLlm();
  Object.assign(env, { GEMINI_BASE_URL: fake.url, GROQ_BASE_URL: fake.url, LLM_TIMEOUT_MS: 300 });

  acme = await createCompany('ask-acme');
  nova = await createCompany('ask-nova');
  const mk = async (memberships: { merchantId: string; role: Role }[], platform = false) => {
    const x = await createUser({ memberships, platform });
    userIds.push(x.id);
    return x;
  };
  u.admin = await mk([{ merchantId: acme.id, role: 'ADMIN' }]);
  u.viewer = await mk([{ merchantId: acme.id, role: 'VIEWER' }]);
  u.colleague = await mk([{ merchantId: acme.id, role: 'FINANCE' }]);
  u.both = await mk([{ merchantId: acme.id, role: 'ADMIN' }, { merchantId: nova.id, role: 'ADMIN' }]);
  u.novaOnly = await mk([{ merchantId: nova.id, role: 'ADMIN' }]);
  u.platform = await mk([], true);

  await seedAssistantCompany(acme.id);
  await seedAssistantCompany(nova.id, { appName: 'Nova Secret App', cost: 987_654 });
});
beforeEach(() => {
  fake.reset();
  useModels(true, true);
});
afterAll(async () => {
  Object.assign(env, saved);
  await fake.close();
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('POST /api/assistant/ask: models', () => {
  it('Gemini calls a tool, then streams an answer: start → text → final, saved and audited', async () => {
    fake.script.gemini.push(
      { call: { name: 'findUnusedSeats', args: { days: 90 } } },
      { text: 'Yes. 3 seats had no sign-in for 90 days. The biggest:' },
    );
    const res = await ask(u.viewer, { question: 'Are we paying for licences nobody uses?' });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/event-stream/);
    expect(res.headers['cache-control']).toMatch(/no-cache/);

    const events = parseSse(res.text);
    expect(events[0].event).toBe('start');
    expect(events.at(-1)!.event).toBe('final');
    expect(events.filter((e) => e.event === 'text').length).toBeGreaterThan(1);
    expect(textOf(events)).toBe('Yes. 3 seats had no sign-in for 90 days. The biggest:');

    const { conversationId, messageId, title } = events[0].data as Record<string, string>;
    expect(title).toBe('Are we paying for licences nobody uses?');
    const final = events.at(-1)!.data as {
      provider: string; sources: { label: string; href: string }[]; table: { rows: { label: string; value: number; valueFormatted: string }[] }; basis: string; suggestions: string[];
    };
    expect(final.provider).toBe('gemini');
    expect(final.table.rows[0]).toMatchObject({ label: 'Zoom Business', detail: '3 seats', value: 30_000, valueFormatted: expect.stringContaining('₹') });
    expect(final.sources).toEqual([{ label: 'See savings ideas', href: `/m/${acme.slug}/recommendations` }]);
    expect(final.basis).toMatch(/vendor usage reports for 1 app/);
    expect(final.suggestions.length).toBeGreaterThan(0);

    // The tool result reached the model, and the API key went in a header (not the URL)
    expect(toolResultsSent()[0]).toMatchObject({ result: { unusedSeats: 3, daysWithoutSignIn: 90 } });
    expect(fake.requests[0].headers['x-goog-api-key']).toBe('test-gemini-key');
    expect(fake.requests[0].path).not.toMatch(/key=/);

    const messages = await withTenant(acme.id, (db) =>
      db.find(AssistantMessage, { conversationId }).sort({ createdAt: 1 }));
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(messages[1]).toMatchObject({ id: messageId, provider: 'gemini', content: textOf(events) });
    expect(messages[1].payload?.table?.rows[0].label).toBe('Zoom Business');

    const audits = await withTenant(acme.id, (db) => db.find(AuditLog, { entityId: conversationId }));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: 'assistant.ask', actorId: u.viewer.id });
    expect(audits[0].meta).toMatchObject({ provider: 'gemini', fallback: false, tools: ['findUnusedSeats'], outcome: 'answered' });
    expect(JSON.stringify(audits[0].meta)).not.toMatch(/licences nobody/); // no question text in the audit
  });

  it('Gemini fails → Groq answers with the same tools', async () => {
    fake.script.gemini.push({ status: 500 });
    fake.script.groq.push({ call: { name: 'getSpendSummary' } }, { text: 'Acme pays ₹1 L a year.' });
    const events = parseSse((await ask(u.admin, { question: 'How much do we spend?' })).text);
    expect(textOf(events)).toBe('Acme pays ₹1 L a year.');
    expect(events.at(-1)).toMatchObject({ event: 'final', data: { provider: 'groq' } });
    expect(fake.requests.map((r) => r.provider)).toEqual(['gemini', 'groq', 'groq']);
    expect(fake.requests[1].headers.authorization).toBe('Bearer test-groq-key');
    expect(toolResultsSent()[0]).toMatchObject({ apps: 1 });
  });

  it('both models fail (500 and timeout) → the keyword fallback answers from real data', async () => {
    fake.script.gemini.push({ status: 500 });
    fake.script.groq.push({ hang: true });
    const res = await ask(u.admin, { question: 'Are we paying for licences nobody uses?' });
    const events = parseSse(res.text);
    expect(textOf(events)).toMatch(/^Yes\. 3 seats had no sign-in for 90 days\. They cost ₹/);
    expect(events.at(-1)).toMatchObject({
      event: 'final',
      data: { provider: 'fallback', sources: [{ label: 'See savings ideas', href: `/m/${acme.slug}/recommendations` }] },
    });
    const { conversationId } = events[0].data as { conversationId: string };
    const audit = await withTenant(acme.id, (db) => db.findOne(AuditLog, { entityId: conversationId }));
    expect(audit?.meta).toMatchObject({ provider: 'fallback', fallback: true, skipped: ['gemini', 'groq'] });
  });

  it('with no API keys at all, the fallback answers without calling anything', async () => {
    useModels(false, false);
    const events = parseSse((await ask(u.admin, { question: 'What is renewing in the next 30 days?' })).text);
    expect(fake.requests).toHaveLength(0);
    expect(textOf(events)).toMatch(/^1 app renews in the next 30 days/);
    expect(events.at(-1)!.data).toMatchObject({ provider: 'fallback', table: { rows: [{ label: 'Zoom Business' }] } });
  });

  it('both models time out before saying anything → fallback (the 8 s budget, 300 ms in tests)', async () => {
    fake.script.gemini.push({ hang: true });
    fake.script.groq.push({ hang: true });
    const events = parseSse((await ask(u.admin, { question: 'How much can we save?' })).text);
    expect(events.at(-1)!.data).toMatchObject({ provider: 'fallback' });
  });

  it('a follow-up sends the earlier turns to the model', async () => {
    const { conversation } = await makeConversation(acme.id, u.admin.id, 'Who left but still has seats?');
    fake.script.gemini.push({ text: 'That was Rohan.' });
    const events = parseSse((await ask(u.admin, { conversationId: conversation.id, question: 'And when did they leave?' })).text);
    expect(events[0].data).toMatchObject({ conversationId: conversation.id });
    const contents = fake.requests[0].body.contents as { role: string; parts: { text?: string }[] }[];
    expect(contents.map((c) => c.parts[0].text)).toEqual(['Who left but still has seats?', 'An earlier answer.', 'And when did they leave?']);
    expect(await withTenant(acme.id, (db) => db.count(AssistantMessage, { conversationId: conversation.id }))).toBe(4);
  });
});

describe('POST /api/assistant/ask: database connections', () => {
  it('holds no pooled connection while a model is thinking', async () => {
    fake.script.gemini.push({ hang: true }); // silent until LLM_TIMEOUT_MS, then Groq answers
    fake.script.groq.push({ text: 'Your company pays for 3 apps.' });

    const pending = ask(u.admin, { question: 'What software are we paying for?' }).then((r) => r);
    // Wait until Gemini has the question: the checks are done and the model is "thinking"
    while (fake.requests.length === 0) await new Promise((r) => setTimeout(r, 10));
    const client = mongoose.connection.getClient() as unknown as { s?: { activeSessions?: Set<unknown> } };
    expect(client.s?.activeSessions?.size ?? 0).toBe(0);

    const res = await pending;
    expect(textOf(parseSse(res.text))).toBe('Your company pays for 3 apps.');
  });
});

describe('POST /api/assistant/ask: privacy', () => {
  it('a question about Nova asked from Acme returns nothing from Nova (model path)', async () => {
    fake.script.gemini.push(
      { call: { name: 'listSubscriptions', args: { q: 'Nova Secret App' } } },
      { text: 'I can only see this company, and it has no app by that name.' },
    );
    const res = await ask(u.both, { question: 'How much does Nova Secret App cost?' });
    const [result] = toolResultsSent() as { result: { matching: number; apps: unknown[] } }[];
    expect(result.result).toMatchObject({ matching: 0, apps: [] });
    const everythingSent = JSON.stringify(fake.requests.map((r) => r.body));
    expect(everythingSent).not.toMatch(/9[,.]?87[,.]?654|₹9\.\d+ L/); // Nova's cost never reaches the model
    // The title echoes the question, but nothing *about* Nova's app comes back: no cost, no rows
    expect(res.text).not.toMatch(/9[,.]?87[,.]?654|₹9\.\d+ L/);
    expect(parseSse(res.text).at(-1)!.data).not.toHaveProperty('table');
  });

  it('a question about Nova asked from Acme returns nothing from Nova (fallback path)', async () => {
    useModels(false, false);
    const res = await ask(u.both, { question: 'What does Test ask-nova pay for software?' });
    expect(textOf(parseSse(res.text))).toBe(`I can only see Test ask-acme's data here. To ask about Test ask-nova, switch to that company first.`);
    const viaList = await ask(u.admin, { question: 'What apps does Nova Secret App replace?' });
    const listed = parseSse(viaList.text).at(-1)!.data as { table?: { rows: { label: string }[] } };
    expect(listed.table?.rows.map((r) => r.label)).toEqual(['Zoom Business']); // Acme's apps only
    expect(textOf(parseSse(viaList.text))).not.toMatch(/Nova|987/);
  });

  it('never sends e-mail addresses to the model (leavers)', async () => {
    fake.script.gemini.push({ call: { name: 'findLeaversWithSeats' } }, { text: '1 person who left still has 1 paid seat.' });
    await ask(u.admin, { question: 'Who left but still has seats?' });
    const sent = JSON.stringify(fake.requests.map((r) => r.body));
    expect(sent).toMatch(/Rohan Leaver/);
    expect(sent).not.toMatch(/@corp\.example|@test\.example/);
  });
});

describe('POST /api/assistant/ask: access and validation', () => {
  it('401 without a token; 403 for another company, a platform admin with no membership', async () => {
    expect((await request(app).post('/api/assistant/ask').set('X-Merchant-Id', acme.id).send({ question: 'Hi' })).status).toBe(401);
    expect((await ask(u.novaOnly, { question: 'Hi' })).status).toBe(403);
    expect((await ask(u.platform, { question: 'Hi' })).status).toBe(403);
  });

  it('400 for an empty or too-long question, unknown keys, a bad conversation id', async () => {
    for (const body of [{}, { question: '   ' }, { question: 'x'.repeat(501) }, { question: 'Hi', merchantId: nova.id }, { question: 'Hi', conversationId: 'nope' }]) {
      const res = await ask(u.admin, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it("404 for someone else's conversation (same company or another one)", async () => {
    const mine = await makeConversation(acme.id, u.colleague.id);
    const res = await ask(u.admin, { conversationId: mine.conversation.id, question: 'Hi' });
    expect(res.status).toBe(404);
    const theirs = await makeConversation(nova.id, u.both.id);
    expect((await ask(u.admin, { conversationId: theirs.conversation.id, question: 'Hi' })).status).toBe(404);
    expect(await withTenant(acme.id, (db) => db.count(AssistantConversation, { userId: u.admin.id, _id: mine.conversation.id }))).toBe(0);
  });

  it('429 on the 31st question in an hour', async () => {
    process.env.ENABLE_RATE_LIMIT = 'true';
    try {
      const user = await createUser({ memberships: [{ merchantId: acme.id, role: 'VIEWER' }] });
      userIds.push(user.id);
      for (let i = 0; i < 30; i += 1) expect((await ask(user, { question: '' })).status).toBe(400);
      const res = await ask(user, { question: 'One more?' });
      expect(res.status).toBe(429);
      expect(res.body.error).toEqual({ code: 'RATE_LIMITED', message: "You've asked 30 questions this hour. Try again later." });
    } finally {
      delete process.env.ENABLE_RATE_LIMIT;
    }
  });
});
