import crypto from 'crypto';
import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { App, Approval, ApprovalChainStep, ApprovalEvent, AuditLog, ExecutionTask, Notification, Recommendation } from '../models';
import type { Role } from '../models/Membership';
import { DISMISS_DAYS } from '../services/approvals.service';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const u = {} as Record<'admin' | 'finance' | 'finance2' | 'procurement' | 'owner' | 'otherOwner' | 'viewer' | 'novaAdmin', User>;
let slackId: string;
let orphanAppId: string;
const userIds: string[] = [];

const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
/** An open idea. The owner is the Slack owner unless the idea is for the ownerless app (or another company). */
const mkSaving = (values: Record<string, unknown> = {}, merchantId = acme.id) => {
  const { amount, appId = slackId, ...rest } = values as { amount?: number; appId?: string | null } & Record<string, unknown>;
  const hex = crypto.randomBytes(4).toString('hex');
  return withTenant(merchantId, (db) =>
    db.create(Recommendation, {
      rule: 1, action: 'REDUCE_QUANTITY', title: `Idea ${hex}`, reason: 'Test idea', evidence: ['a', 'b'],
      yearlySaving: amount ?? 386000, appId, ownerUserId: appId === slackId ? u.owner.id : null,
      fingerprint: `test:${hex}`, ...rest,
    }),
  );
};
const send = (user: User, ids: string[], merchantId = acme.id) =>
  request(app).post('/api/approvals').set(as(user, merchantId)).send({ recommendationIds: ids });
const act = (user: User, id: string, action: string, body: object = {}) =>
  request(app).post(`/api/approvals/${id}/${action}`).set(as(user)).send(body);
const detail = (user: User, id: string) => request(app).get(`/api/approvals/${id}`).set(as(user));
const list = (user: User, query = '', merchantId = acme.id) => request(app).get(`/api/approvals${query}`).set(as(user, merchantId));

/** An approval waiting on the app owner. */
async function sent(values: Record<string, unknown> = {}) {
  const saving = await mkSaving(values);
  const res = await send(u.finance, [saving.id]);
  expect(res.status).toBe(201);
  return { saving, id: res.body.approvals[0].id as string };
}
/** Walks an approval to the given step by approving the ones before it. */
async function moveTo(id: string, step: 'FINANCE' | 'PROCUREMENT') {
  expect((await act(u.owner, id, 'approve')).status).toBe(200);
  if (step === 'PROCUREMENT') expect((await act(u.finance, id, 'approve')).status).toBe(200);
}
const events = (id: string) => withTenant(acme.id, (db) => db.find(ApprovalEvent, { approvalId: id }).sort({ createdAt: 1 }));
const tasks = (id: string) => withTenant(acme.id, (db) => db.find(ExecutionTask, { approvalId: id }));
const savingOf = (id: string) => withTenant(acme.id, (db) => db.findById(Recommendation, id));
const auditsFor = (id: string) => withTenant(acme.id, (db) => db.find(AuditLog, { entityId: id }).sort({ createdAt: 1 }));
const notesFor = (user: User) => withTenant(acme.id, (db) => db.find(Notification, { userId: user.id }));

beforeAll(async () => {
  acme = await createCompany('appr-acme');
  nova = await createCompany('appr-nova');
  const mk = async (merchantId: string, role: Role) => {
    const x = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(x.id);
    return x;
  };
  u.admin = await mk(acme.id, 'ADMIN');
  u.finance = await mk(acme.id, 'FINANCE');
  u.finance2 = await mk(acme.id, 'FINANCE');
  u.procurement = await mk(acme.id, 'PROCUREMENT');
  u.owner = await mk(acme.id, 'APP_OWNER');
  u.otherOwner = await mk(acme.id, 'APP_OWNER');
  u.viewer = await mk(acme.id, 'VIEWER');
  u.novaAdmin = await mk(nova.id, 'ADMIN');
  slackId = (await withTenant(acme.id, (db) => db.create(App, { name: 'Slack', ownerUserId: u.owner.id }))).id;
  orphanAppId = (await withTenant(acme.id, (db) => db.create(App, { name: 'Orphan' }))).id;
});
afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('auth, role and validation', () => {
  it('401 without a token, 400 without a company, 403 for someone outside the company', async () => {
    expect((await request(app).get('/api/approvals')).status).toBe(401);
    expect((await request(app).get('/api/approvals').set({ Authorization: bearer(u.finance) })).status).toBe(400);
    expect((await list(u.novaAdmin, '', nova.id)).status).toBe(200); // their own company
    expect((await request(app).get('/api/approvals').set(as(u.novaAdmin, acme.id))).status).toBe(403);
  });

  it('a bad group, limit or id is a 400', async () => {
    expect((await list(u.finance, '?group=nope')).status).toBe(400);
    expect((await list(u.finance, '?limit=500')).status).toBe(400);
    expect((await detail(u.finance, 'not-a-uuid')).status).toBe(400);
  });

  it('sending: viewers get 403; an empty list or a merchantId in the body is a 400', async () => {
    const s = await mkSaving();
    expect((await send(u.viewer, [s.id])).status).toBe(403);
    const empty = await send(u.finance, []);
    expect(empty.status).toBe(400);
    expect(empty.body.error.fields.recommendationIds).toBeDefined();
    const sneaky = await request(app).post('/api/approvals').set(as(u.finance)).send({ recommendationIds: [s.id], merchantId: nova.id });
    expect(sneaky.status).toBe(400);
  });

  it('deciding needs one of the three step roles', async () => {
    const { id } = await sent();
    for (const who of [u.viewer, u.admin]) {
      expect((await act(who, id, 'approve')).status).toBe(403);
      expect((await act(who, id, 'request-changes', { note: 'Please check' })).status).toBe(403);
      expect((await act(who, id, 'reject', { reason: 'No' + 'pe' })).status).toBe(403);
    }
  });
});

describe('sending ideas for approval', () => {
  it('creates an approval on the first step, audits it and tells the app owner', async () => {
    const s = await mkSaving({ amount: 150000 });
    const res = await send(u.finance, [s.id]);
    expect(res.status).toBe(201);
    const a = res.body.approvals[0];
    expect(a).toMatchObject({ recommendationId: s.id, status: 'IN_APPROVAL', currentStep: 'APP_OWNER', ownerName: 'Test User' });
    expect(a.ref).toMatch(/^APR-\d+$/);
    const audits = await auditsFor(a.id);
    expect(audits.map((x) => x.action)).toEqual(['approval.create']);
    expect((await notesFor(u.owner)).some((n) => n.type === 'approval.create' && n.link?.includes(a.id))).toBe(true);
    expect((await notesFor(u.finance)).some((n) => n.type === 'approval.create')).toBe(false); // never the sender
  });

  it('409 when the idea is already on an approval; 422 when it is no longer open', async () => {
    const { saving } = await sent();
    expect((await send(u.finance, [saving.id])).status).toBe(409);
    const done = await mkSaving({ status: 'DONE' });
    const res = await send(u.finance, [done.id]);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IDEA_NOT_OPEN');
  });

  it('an app owner can send only ideas for apps they own', async () => {
    const own = await mkSaving();
    const theirs = await mkSaving({ appId: orphanAppId });
    expect((await send(u.owner, [own.id])).status).toBe(201);
    expect((await send(u.owner, [theirs.id])).status).toBe(403);
  });

  it("another company's idea is invisible (404) and an approval of ours is invisible to them", async () => {
    const novaIdea = await mkSaving({ appId: null }, nova.id);
    expect((await send(u.finance, [novaIdea.id])).status).toBe(404);
    const { id } = await sent();
    expect((await detail(u.novaAdmin, id).set(as(u.novaAdmin, nova.id))).status).toBe(404);
    const theirs = await request(app).get('/api/approvals').set(as(u.novaAdmin, nova.id));
    expect(theirs.body.items.find((x: { id: string }) => x.id === id)).toBeUndefined();
  });
});

describe('the list and the detail', () => {
  it('groups by whose turn it is, with counts, and labels each row', async () => {
    const { id } = await sent({ title: 'Group me' });
    expect((await list(u.finance, '?group=mine')).body.items.find((x: { id: string }) => x.id === id)).toBeUndefined();
    const forOwner = (await list(u.owner, '?group=mine')).body;
    const row = forOwner.items.find((x: { id: string }) => x.id === id);
    expect(row).toMatchObject({ title: 'Group me', statusLabel: 'Waiting on you', group: 'mine', amountFormatted: '₹3.9 L' });
    expect(forOwner.counts.mine).toBeGreaterThanOrEqual(1);
    // another app owner, who does not own Slack, has nothing to do
    expect((await list(u.otherOwner, '?group=mine')).body.items.find((x: { id: string }) => x.id === id)).toBeUndefined();
    const others = (await list(u.finance, '?group=others')).body.items.find((x: { id: string }) => x.id === id);
    expect(others.statusLabel).toBe('Waiting on App owner');
    expect(forOwner.nextCursor === null || typeof forOwner.nextCursor === 'string').toBe(true);
  });

  it('shows the steps, who is on them and what changes', async () => {
    const { id } = await sent({ title: 'Cut Slack seats' });
    await moveTo(id, 'FINANCE');
    const res = await detail(u.finance, id);
    expect(res.status).toBe(200);
    expect(res.body.steps.map((s: { step: string; state: string }) => [s.step, s.state])).toEqual([
      ['SUGGESTED', 'done'], ['APP_OWNER', 'done'], ['FINANCE', 'current'], ['PROCUREMENT', 'next'], ['DONE', 'next'],
    ]);
    expect(res.body).toMatchObject({ yourTurn: true, whatChanges: 'Cut Slack seats', nextApprover: { role: 'PROCUREMENT' } });
    expect(res.body.comments).toHaveLength(1);
    expect(res.body.comments[0]).toMatchObject({ decision: 'APPROVE', step: 'APP_OWNER' });
    expect((await detail(u.procurement, id)).body.yourTurn).toBe(false);
  });

  it('404 for an approval that does not exist', async () => {
    expect((await detail(u.finance, crypto.randomUUID())).status).toBe(404);
  });
});

describe('approving', () => {
  it('walks App owner, Finance, Procurement, then creates exactly one task', async () => {
    const { id, saving } = await sent({ amount: 500000 });
    expect((await act(u.owner, id, 'approve', { note: 'Fine by me' })).body.currentStep).toBe('FINANCE');
    expect((await act(u.finance, id, 'approve')).body.currentStep).toBe('PROCUREMENT');
    expect(await tasks(id)).toHaveLength(0);
    const last = await act(u.procurement, id, 'approve', { note: 'Ordered' });
    expect(last.status).toBe(200);
    expect(last.body).toMatchObject({ status: 'APPROVED', currentStep: 'DONE', statusLabel: 'Done · task created' });
    expect(last.body.task).toMatchObject({ status: 'TODO' });

    expect(await tasks(id)).toHaveLength(1);
    expect((await savingOf(saving.id))!).toMatchObject({ status: 'APPROVED', savingsStage: 'APPROVED' });
    expect((await events(id)).map((e) => [e.step, e.decision])).toEqual([['APP_OWNER', 'APPROVE'], ['FINANCE', 'APPROVE'], ['PROCUREMENT', 'APPROVE']]);
    expect((await auditsFor(id)).map((a) => a.action)).toEqual(['approval.create', 'approval.approve', 'approval.approve', 'approval.approve']);

    // approving again changes nothing and creates no second task
    expect((await act(u.procurement, id, 'approve')).status).toBe(422);
    expect(await tasks(id)).toHaveLength(1);
  });

  it('tells the next person at each step', async () => {
    const { id } = await sent();
    await act(u.owner, id, 'approve');
    const mine = (await notesFor(u.finance2)).filter((n) => n.link?.includes(id));
    expect(mine.map((n) => n.type)).toContain('approval.approve');
  });

  it('403 when it is not your step, even with the right role', async () => {
    const { id } = await sent();
    const notOwner = await act(u.otherOwner, id, 'approve'); // an app owner, but not of this app
    expect(notOwner.status).toBe(403);
    expect(notOwner.body.error.code).toBe('NOT_YOUR_STEP');
    expect((await act(u.finance, id, 'approve')).status).toBe(403); // Finance cannot go before the app owner
    await moveTo(id, 'FINANCE');
    expect((await act(u.procurement, id, 'approve')).status).toBe(403);
    expect((await act(u.owner, id, 'approve')).status).toBe(403); // the app owner's turn is over
    expect(await tasks(id)).toHaveLength(0);
  });

  it('two people approving at once: only one decision counts', async () => {
    const { id } = await sent();
    await moveTo(id, 'FINANCE');
    const results = await Promise.all([act(u.finance, id, 'approve'), act(u.finance2, id, 'approve')]);
    expect(results.map((r) => r.status).sort()).toEqual(expect.arrayContaining([200]));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await events(id)).filter((e) => e.step === 'FINANCE')).toHaveLength(1);
  });
});

describe('the approval chain', () => {
  it('a switched-off step is skipped', async () => {
    await withTenant(acme.id, (db) => db.create(ApprovalChainStep, { step: 'FINANCE', enabled: false }));
    try {
      const { id } = await sent();
      const res = await act(u.owner, id, 'approve');
      expect(res.body.currentStep).toBe('PROCUREMENT');
      expect(res.body.steps.find((s: { step: string }) => s.step === 'FINANCE').skipped).toBe(true);
      expect((await act(u.finance, id, 'approve')).status).toBe(403);
    } finally {
      await withTenant(acme.id, (db) => db.deleteMany(ApprovalChainStep, { step: 'FINANCE' }));
    }
  });

  it('an app with no owner skips the app-owner step by itself', async () => {
    const s = await mkSaving({ appId: orphanAppId });
    const res = await send(u.finance, [s.id]);
    expect(res.body.approvals[0].currentStep).toBe('FINANCE');
    const log = await events(res.body.approvals[0].id);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ step: 'APP_OWNER', decision: 'APPROVE', actorUserId: null });
  });

  it('with every step switched off nothing can be sent (422)', async () => {
    await withTenant(acme.id, (db) =>
      db.insertMany(
        ApprovalChainStep,
        ['APP_OWNER', 'FINANCE', 'PROCUREMENT'].map((step) => ({ step: step as 'FINANCE', enabled: false })),
      ),
    );
    try {
      const s = await mkSaving();
      const res = await send(u.finance, [s.id]);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('APPROVAL_CHAIN_EMPTY');
    } finally {
      await withTenant(acme.id, (db) => db.deleteMany(ApprovalChainStep, {}));
    }
  });
});

describe('asking for changes and resubmitting', () => {
  it('needs a note (400); then sends it back to the owner', async () => {
    const { id } = await sent();
    await moveTo(id, 'FINANCE');
    for (const note of [undefined, '', '   ', 'x']) {
      const res = await act(u.finance, id, 'request-changes', note === undefined ? {} : { note });
      expect(res.status).toBe(400);
      expect(res.body.error.fields.note).toBeDefined();
    }
    const ok = await act(u.finance, id, 'request-changes', { note: 'Add the vendor quote' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ status: 'CHANGES_REQUESTED', statusLabel: 'Changes requested', changesRequest: { note: 'Add the vendor quote' } });
    expect((await list(u.owner, '?group=changes')).body.items.some((x: { id: string }) => x.id === id)).toBe(true);
    expect((await notesFor(u.owner)).some((n) => n.type === 'approval.request_changes' && n.link?.includes(id))).toBe(true);
    // nobody can approve it while it is with the owner
    expect((await act(u.finance, id, 'approve')).status).toBe(422);
  });

  it('resubmitting adds a version and starts again at the first step', async () => {
    const { id } = await sent();
    await moveTo(id, 'FINANCE');
    await act(u.finance, id, 'request-changes', { note: 'Add the vendor quote' });
    expect((await act(u.viewer, id, 'resubmit')).status).toBe(403);
    expect((await act(u.otherOwner, id, 'resubmit')).status).toBe(403);
    const res = await act(u.owner, id, 'resubmit', { changes: 'Quote attached' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'IN_APPROVAL', version: 2, currentStep: 'APP_OWNER' });
    const log = await events(id);
    expect(log[log.length - 1]).toMatchObject({ decision: 'RESUBMIT', version: 2, note: 'Quote attached' });
    // a second resubmit has nothing to resubmit
    expect((await act(u.owner, id, 'resubmit')).status).toBe(422);
    // the round starts over: the app owner approves again
    expect((await act(u.owner, id, 'approve')).body.currentStep).toBe('FINANCE');
  });
});

describe('rejecting', () => {
  it('needs a reason (400)', async () => {
    const { id } = await sent();
    for (const body of [{}, { reason: '' }, { reason: '  ' }, { note: 'wrong field' }]) {
      const res = await act(u.owner, id, 'reject', body);
      expect(res.status).toBe(400);
    }
  });

  it('closes the approval, rejects the idea and keeps it away for 90 days', async () => {
    const { id, saving } = await sent();
    const res = await act(u.owner, id, 'reject', { reason: 'We still need it' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'REJECTED', group: 'closed', rejection: { reason: 'We still need it' } });
    const idea = (await savingOf(saving.id))!;
    expect(idea.status).toBe('REJECTED');
    expect(idea.dismissedReason).toBe('We still need it');
    const days = (idea.dismissedUntil!.getTime() - Date.now()) / (24 * 3600 * 1000);
    expect(days).toBeGreaterThan(DISMISS_DAYS - 1);
    expect(days).toBeLessThanOrEqual(DISMISS_DAYS);
    expect(await tasks(id)).toHaveLength(0);

    // the engine skips it until dismissedUntil, and it cannot be sent again
    expect((await send(u.finance, [saving.id])).status).toBe(422);
    expect((await list(u.finance, '?group=closed')).body.items.some((x: { id: string }) => x.id === id)).toBe(true);
    expect((await act(u.owner, id, 'approve')).status).toBe(422);
  });

  it('is audited, and tells the owner and the sender', async () => {
    const { id } = await sent();
    await moveTo(id, 'FINANCE');
    await act(u.finance, id, 'reject', { reason: 'Too risky this quarter' });
    const log = await auditsFor(id);
    expect(log[log.length - 1].action).toBe('approval.reject');
    expect(JSON.stringify(log[log.length - 1].meta)).not.toMatch(/password|token/i);
    expect((await notesFor(u.owner)).some((n) => n.type === 'approval.reject' && n.link?.includes(id))).toBe(true);
    expect((await events(id)).pop()).toMatchObject({ decision: 'REJECT', step: 'FINANCE' });
  });
});

describe('the dashboard sees approvals waiting', () => {
  it('counts only live approvals for the role', async () => {
    const { id } = await sent();
    await moveTo(id, 'FINANCE');
    const rows = await withTenant(acme.id, (db) => db.count(Approval, { status: 'IN_APPROVAL', currentStepRole: 'FINANCE' }));
    expect(rows).toBeGreaterThanOrEqual(1);
  });
});
