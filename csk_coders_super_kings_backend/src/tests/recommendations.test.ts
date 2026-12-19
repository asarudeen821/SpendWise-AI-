import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { Approval, AuditLog, Notification, Recommendation } from '../models';
import type { Role } from '../models/Membership';
import { runEngine } from '../services/recommendationEngine';
import { DISMISS_DAYS } from '../services/recommendations.service';
import { acmeIdeas, novaIdeas } from '../seeds/recommendations';
import { seedIdeas } from '../seeds/ideas';
import { seedCompany } from '../seeds/company';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
let engineCo: Awaited<ReturnType<typeof createCompany>>;
const u = {} as Record<'admin' | 'finance' | 'viewer' | 'novaAdmin' | 'engineAdmin', User>;
const userIds: string[] = [];
const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const list = (user: User, query = '', merchantId = acme.id) => request(app).get(`/api/recommendations${query}`).set(as(user, merchantId));

beforeAll(async () => {
  acme = await createCompany('rec-acme');
  nova = await createCompany('rec-nova');
  engineCo = await createCompany('rec-engine');
  const mk = async (merchantId: string, role: Role) => {
    const x = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(x.id);
    return x;
  };
  u.admin = await mk(acme.id, 'ADMIN');
  u.finance = await mk(acme.id, 'FINANCE');
  u.viewer = await mk(acme.id, 'VIEWER');
  u.novaAdmin = await mk(nova.id, 'ADMIN');
  u.engineAdmin = await mk(engineCo.id, 'ADMIN');
  await seedIdeas(acme.id, acmeIdeas());
  await seedIdeas(nova.id, novaIdeas());
});
afterAll(async () => {
  await cleanup([acme.id, nova.id, engineCo.id], userIds);
  await closeDb();
});

describe('GET /api/recommendations', () => {
  it('the Acme seed has 24 open ideas worth ₹38.6 L, split 6/7/5/3/2/1, biggest saving first', async () => {
    const res = await list(u.finance, '?limit=100');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(24);
    expect(res.body.total).toMatchObject({ count: 24, amount: 3_860_000, amountFormatted: '₹38.6 L' });
    const by = Object.fromEntries(res.body.summary.map((s: { action: string; count: number; amount: number }) => [s.action, [s.count, s.amount]]));
    expect(by).toEqual({
      REASSIGN: [6, 410_000], DOWNGRADE: [7, 940_000], CONSOLIDATE: [5, 1_020_000],
      CANCEL: [3, 1_090_000], REDUCE_QUANTITY: [2, 240_000], REVIEW_RENEWAL: [1, 160_000],
    });
    const amounts = res.body.items.map((i: { yearlySaving: number }) => i.yearlySaving);
    expect(amounts).toEqual([...amounts].sort((a: number, b: number) => b - a));
    expect(res.body.items[0]).toMatchObject({ status: 'OPEN', yearlySavingFormatted: expect.stringMatching(/^₹/) });
    expect(res.body.items.every((i: { evidence: string[] }) => i.evidence.length >= 2 && i.evidence.length <= 3)).toBe(true);
  });

  it('filters by type without changing the summary, and pages without repeats', async () => {
    const cancel = await list(u.finance, '?type=cancel');
    expect(cancel.body.items).toHaveLength(3);
    expect(cancel.body.summary.find((s: { action: string }) => s.action === 'DOWNGRADE').count).toBe(7);
    const a = await list(u.finance, '?limit=10');
    const b = await list(u.finance, `?limit=10&cursor=${a.body.nextCursor}`);
    const c = await list(u.finance, `?limit=10&cursor=${b.body.nextCursor}`);
    const ids = [...a.body.items, ...b.body.items, ...c.body.items].map((i: { id: string }) => i.id);
    expect(new Set(ids).size).toBe(24);
    expect(c.body.nextCursor).toBeNull();
  });

  it('400 for a bad limit, type or cursor; 401 without a token; another company sees only its own', async () => {
    expect((await list(u.finance, '?limit=0')).status).toBe(400);
    expect((await list(u.finance, '?type=nope')).status).toBe(400);
    expect((await list(u.finance, '?cursor=junk')).status).toBe(400);
    expect((await request(app).get('/api/recommendations')).status).toBe(401);
    const theirs = await list(u.novaAdmin, '?limit=100', nova.id);
    expect(theirs.body.items).toHaveLength(2);
    expect(await list(u.novaAdmin, '', acme.id).then((r) => r.status)).toBe(403);
  });
});

describe('dismissing', () => {
  it('sets it aside for 90 days, hides it from the open list, and is audited', async () => {
    const first = (await list(u.finance)).body.items[0];
    const res = await request(app).post(`/api/recommendations/${first.id}/dismiss`).set(as(u.finance)).send({ reason: 'Not now' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('DISMISSED');
    const days = (new Date(res.body.dismissedUntil).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(DISMISS_DAYS - 1);
    expect(days).toBeLessThanOrEqual(DISMISS_DAYS);
    expect((await list(u.finance, '?limit=100')).body.items.find((i: { id: string }) => i.id === first.id)).toBeUndefined();
    const audits = await withTenant(acme.id, (db) => db.find(AuditLog, { entityId: first.id }));
    expect(audits.map((a) => a.action)).toContain('recommendation.dismiss');
    expect((await request(app).post(`/api/recommendations/${first.id}/dismiss`).set(as(u.finance)).send({})).status).toBe(422);

    // undo brings it back
    expect((await request(app).post(`/api/recommendations/${first.id}/restore`).set(as(u.finance))).status).toBe(200);
    expect((await list(u.finance, '?limit=100')).body.items).toHaveLength(24);
  });

  it('viewers get 403; an unknown id is 404; a bad reason is 400', async () => {
    const first = (await list(u.finance)).body.items[0];
    expect((await request(app).post(`/api/recommendations/${first.id}/dismiss`).set(as(u.viewer)).send({})).status).toBe(403);
    expect((await request(app).post('/api/recommendations/00000000-0000-4000-8000-000000000000/dismiss').set(as(u.finance)).send({})).status).toBe(404);
    expect((await request(app).post(`/api/recommendations/${first.id}/dismiss`).set(as(u.finance)).send({ reason: 'x'.repeat(501) })).status).toBe(400);
  });

  it("another company's idea is invisible (404)", async () => {
    const [mine] = (await list(u.novaAdmin, '', nova.id)).body.items;
    expect((await request(app).post(`/api/recommendations/${mine.id}/dismiss`).set(as(u.finance)).send({})).status).toBe(404);
  });
});

describe('sending ideas for approval', () => {
  it('creates one approval per idea on the app-owner step, marks them in approval, and tells the owner', async () => {
    const items = (await list(u.finance, '?limit=3')).body.items as { id: string; owner: { id: string } | null }[];
    const res = await request(app).post('/api/approvals').set(as(u.finance)).send({ recommendationIds: items.map((i) => i.id) });
    expect(res.status).toBe(201);
    expect(res.body.approvals).toHaveLength(3);
    expect(res.body.approvals.every((a: { currentStep: string; status: string }) => a.status === 'IN_APPROVAL')).toBe(true);
    const recs = await withTenant(acme.id, (db) => db.find(Recommendation, { _id: { $in: items.map((i) => i.id) } }));
    expect(recs.every((r) => r.status === 'IN_APPROVAL')).toBe(true);
    expect(await withTenant(acme.id, (db) => db.count(Approval, { recommendationId: { $in: items.map((i) => i.id) } }))).toBe(3);
    const owner = items.find((i) => i.owner)?.owner;
    if (owner) {
      const notes = await withTenant(acme.id, (db) => db.find(Notification, { userId: owner.id }));
      expect(notes.some((n) => n.type === 'approval.create')).toBe(true);
    }
    expect((await list(u.finance, '?limit=100')).body.items).toHaveLength(21);
  });
});

describe('the rule engine', () => {
  it('is on demand for admins only, and a dismissed idea does not come back on the next run', async () => {
    await withTenant(engineCo.id, (db) =>
      seedCompany(db, { slug: 'rec-engine', people: 120, apps: 14, vendors: 6, seats: 100, usedPct: 0.4, spend: 4_000_000, savings: [] }, Date.now()),
    );
    expect((await request(app).post('/api/recommendations/refresh').set(as(u.finance, acme.id))).status).toBe(403);

    const first = await request(app).post('/api/recommendations/refresh').set(as(u.engineAdmin, engineCo.id));
    expect(first.status).toBe(200);
    const open = (await list(u.engineAdmin, '?limit=100', engineCo.id)).body;
    expect(open.items.length).toBeGreaterThan(0);
    expect(open.items.every((i: { reason: string; evidence: string[] }) => i.reason.length > 0 && i.evidence.length >= 1)).toBe(true);

    const again = await request(app).post('/api/recommendations/refresh').set(as(u.engineAdmin, engineCo.id));
    expect(again.body.created).toBe(0); // fingerprints stop duplicates
    expect((await list(u.engineAdmin, '?limit=100', engineCo.id)).body.items).toHaveLength(open.items.length);

    const target = open.items[0];
    await request(app).post(`/api/recommendations/${target.id}/dismiss`).set(as(u.engineAdmin, engineCo.id)).send({});
    const third = await request(app).post('/api/recommendations/refresh').set(as(u.engineAdmin, engineCo.id));
    expect(third.body.reopened).toBe(0);
    const after = (await list(u.engineAdmin, '?limit=100', engineCo.id)).body.items;
    expect(after.find((i: { id: string }) => i.id === target.id)).toBeUndefined();

    // after the 90 days it can come back
    const later = await withTenant(engineCo.id, (db) => runEngine(db, { now: new Date(Date.now() + (DISMISS_DAYS + 1) * 86_400_000) }));
    expect(later.reopened).toBeGreaterThanOrEqual(1);
  });
});
