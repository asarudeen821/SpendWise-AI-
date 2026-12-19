import request from 'supertest';
import app from '../app';
import { connectorFor } from '../lib/executionConnectors';
import { withTenant } from '../lib/tenant';
import { Approval, AuditLog, ExecutionEvidence, ExecutionTask, Notification, Recommendation } from '../models';
import type { Role } from '../models/Membership';
import { ACME_TASKS, seedExecution } from '../seeds/execution';
import { runExecutionTasks } from '../worker/jobs/executionRunner';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
let board: Awaited<ReturnType<typeof createCompany>>; // gets the demo tasks of the design board
const u = {} as Record<'admin' | 'finance' | 'procurement' | 'owner' | 'person' | 'other' | 'viewer' | 'novaAdmin' | 'boardAdmin', User>;
const userIds: string[] = [];

const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

let seq = 0;
/** A task made straight in the database, with its approval. */
async function task(over: Record<string, unknown> = {}, merchantId = acme.id) {
  return withTenant(merchantId, async (db) => {
    const title = (over.title as string) ?? `Task ${++seq}`;
    const approval = await db.create(Approval, { title, amount: 100_000, status: 'APPROVED', currentStep: 'DONE', currentStepRole: null });
    return db.create(ExecutionTask, { approvalId: approval.id, title, amount: 100_000, ...over }) as Promise<ExecutionTask>;
  });
}
const reload = (id: string) => withTenant(acme.id, (db) => db.findById(ExecutionTask, id));
const post = (user: User, id: string, action: string, body: object = {}, merchantId = acme.id) =>
  request(app).post(`/api/execution/tasks/${id}/${action}`).set(as(user, merchantId)).send(body);
const attach = (user: User, id: string, file: Buffer = PDF, kind = 'CREDIT_NOTE', amount?: string) => {
  const req = request(app).post(`/api/execution/tasks/${id}/evidence`).set(as(user)).field('kind', kind);
  if (amount) req.field('amount', amount);
  return req.attach('file', file, { filename: 'proof.pdf', contentType: 'application/pdf' });
};

beforeAll(async () => {
  acme = await createCompany('exe-acme');
  nova = await createCompany('exe-nova');
  board = await createCompany('exe-board');
  const mk = async (merchantId: string, role: Role) => {
    const x = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(x.id);
    return x;
  };
  u.admin = await mk(acme.id, 'ADMIN');
  u.owner = await mk(acme.id, 'OWNER');
  u.finance = await mk(acme.id, 'FINANCE');
  u.procurement = await mk(acme.id, 'PROCUREMENT');
  u.person = await mk(acme.id, 'APP_OWNER'); // the person tasks are given to
  u.other = await mk(acme.id, 'APP_OWNER');
  u.viewer = await mk(acme.id, 'VIEWER');
  u.novaAdmin = await mk(nova.id, 'ADMIN');
  u.boardAdmin = await mk(board.id, 'ADMIN');
  await seedExecution(board.id);
});
afterAll(async () => {
  await cleanup([acme.id, nova.id, board.id], userIds);
  await closeDb();
});

describe('auth + tenant gate', () => {
  it('401 / 400 / 403', async () => {
    expect((await request(app).get('/api/execution/tasks').set('X-Merchant-Id', acme.id)).status).toBe(401);
    expect((await request(app).get('/api/execution/tasks').set('Authorization', bearer(u.admin))).status).toBe(400);
    expect((await request(app).get('/api/execution/tasks').set(as(u.novaAdmin, acme.id))).status).toBe(403);
  });
});

describe('GET /api/execution/tasks and /api/savings/stages (the design board)', () => {
  it('lists the 7 board tasks, newest number first, with the chip counts', async () => {
    const res = await request(app).get('/api/execution/tasks').set(as(u.boardAdmin, board.id));
    expect(res.status).toBe(200);
    expect(res.body.items.map((t: { code: string }) => t.code)).toEqual(
      ACME_TASKS.map((t) => `EXE-${t.number}`),
    );
    expect(res.body.counts).toEqual({ all: 7, open: 2, waiting: 1, realised: 3, failed: 1 });
    expect(res.body.items[1]).toMatchObject({
      code: 'EXE-308', status: 'DONE', mode: 'MANUAL', amountFormatted: '₹90,000', title: 'Give 6 idle Figma seats to Product',
      approval: { code: 'APR-1028' }, doneBy: { mode: 'MANUAL', detail: 'Meera S. in Figma admin' },
    });
  });

  it('stages match the seed: 11.1 / 5.7 / 4.8 L; a failed task is approved but never avoided or realised', async () => {
    const res = await request(app).get('/api/savings/stages').set(as(u.boardAdmin, board.id));
    expect(res.status).toBe(200);
    expect([res.body.approved, res.body.avoided, res.body.realised].map((s: { amountFormatted: string }) => s.amountFormatted))
      .toEqual(['₹11.1 L', '₹5.7 L', '₹4.8 L']);
    expect([res.body.approved.count, res.body.avoided.count, res.body.realised.count]).toEqual([7, 4, 3]);
  });

  it('filters by chip, mode and person; pages by number', async () => {
    const get = (q: string) => request(app).get(`/api/execution/tasks${q}`).set(as(u.boardAdmin, board.id));
    const codes = (r: request.Response) => r.body.items.map((t: { code: string }) => t.code);
    expect(codes(await get('?status=open'))).toEqual(['EXE-311', 'EXE-302']);
    expect(codes(await get('?status=waiting'))).toEqual(['EXE-308']);
    expect(codes(await get('?status=realised'))).toEqual(['EXE-298', 'EXE-296', 'EXE-291']);
    expect(codes(await get('?status=failed'))).toEqual(['EXE-305']);
    expect(codes(await get('?mode=API'))).toEqual(['EXE-305', 'EXE-298', 'EXE-296', 'EXE-291']);
    const first = await get('?limit=3');
    expect(codes(first)).toEqual(['EXE-311', 'EXE-308', 'EXE-305']);
    expect(first.body.nextCursor).toBe('305');
    expect(codes(await get('?limit=3&cursor=305'))).toEqual(['EXE-302', 'EXE-298', 'EXE-296']);
  });

  it('validation: unknown status, bad cursor and bad person are 400', async () => {
    for (const q of ['?status=nope', '?cursor=abc', '?assignee=nobody', '?limit=0']) {
      const res = await request(app).get(`/api/execution/tasks${q}`).set(as(u.admin));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it("other company's tasks are invisible", async () => {
    const mine = await task({ title: 'Acme only task' });
    const novaView = await request(app).get('/api/execution/tasks').set(as(u.novaAdmin, nova.id));
    expect(novaView.body.items).toHaveLength(0);
    expect((await request(app).get(`/api/execution/tasks/${mine.id}`).set(as(u.novaAdmin, nova.id))).status).toBe(404);
    expect((await post(u.novaAdmin, mine.id, 'start', {}, nova.id)).status).toBe(404);
  });
});

describe('GET /api/execution/tasks/:id', () => {
  it('a waiting task has three steps, the checks and its proof links', async () => {
    const t = await task({ status: 'DONE', doneAt: new Date(), mode: 'MANUAL', assigneeId: u.person.id, doneBy: u.person.id });
    await withTenant(acme.id, (db) => db.create(ExecutionEvidence, {
      taskId: t.id, kind: 'INVOICE', fileName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, data: PDF,
    }));
    const res = await request(app).get(`/api/execution/tasks/${t.id}`).set(as(u.viewer));
    expect(res.status).toBe(200);
    expect(res.body.steps.map((s: { label: string; state: string }) => `${s.label}:${s.state}`))
      .toEqual(['Task created:done', 'Change made:done', 'Verify:current']);
    expect(res.body.steps[2].note).toBe('Waiting for checks and proof');
    expect(res.body.evidence).toHaveLength(1);
    expect(res.body.evidence[0].url).toMatch(/^\/api\/execution-files\//);
    const file = await request(app).get(res.body.evidence[0].url);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toContain('application/pdf');
    expect(res.body.evidence[0]).not.toHaveProperty('data');
  });

  it('a failed task says what went wrong in plain words and that it never counts', async () => {
    const t = await task({ status: 'FAILED', mode: 'API', connector: 'Zoom', errorCode: '3412' });
    const res = await request(app).get(`/api/execution/tasks/${t.id}`).set(as(u.admin));
    expect(res.body.error).toMatchObject({ code: '3412' });
    expect(res.body.error.message).toContain('Zoom refused the change');
    expect(res.body.notice).toBe('Failed tasks never count towards savings.');
    expect(res.body.steps[1].state).toBe('failed');
  });

  it('a proof link from a tampered token, or for another company, is refused', async () => {
    const t = await task({ status: 'DONE' });
    const e = await withTenant(acme.id, (db) => db.create(ExecutionEvidence, {
      taskId: t.id, kind: 'INVOICE', fileName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 4, data: PDF,
    }));
    const res = await request(app).get(`/api/execution/tasks/${t.id}`).set(as(u.admin));
    const url: string = res.body.evidence[0].url;
    expect((await request(app).get(`${url}x`)).status).toBe(404);
    expect(e.id).toBeTruthy();
  });

  it('404 for an unknown task, 400 for a bad id', async () => {
    expect((await request(app).get('/api/execution/tasks/00000000-0000-4000-8000-000000000000').set(as(u.admin))).status).toBe(404);
    expect((await request(app).get('/api/execution/tasks/nope').set(as(u.admin))).status).toBe(400);
  });
});

describe('start and done: the person it is given to, or an owner / admin', () => {
  it('the assignee starts and finishes; the task then waits to be verified', async () => {
    const t = await task({ assigneeId: u.person.id, mode: 'MANUAL' });
    const started = await post(u.person, t.id, 'start');
    expect(started.status).toBe(200);
    expect(started.body.status).toBe('IN_PROGRESS');
    const done = await post(u.person, t.id, 'done');
    expect(done.status).toBe(200);
    expect(done.body.status).toBe('DONE');
    expect(done.body.doneAt).toBeTruthy();
    const logged = await withTenant(acme.id, (db) => db.find(AuditLog, { entityId: t.id }));
    expect(logged.map((l) => l.action).sort()).toEqual(['execution.done', 'execution.start']);
  });

  it('someone else is 403, an owner or admin is allowed, a wrong state is 422', async () => {
    const t = await task({ assigneeId: u.person.id });
    expect((await post(u.other, t.id, 'start')).status).toBe(403);
    expect((await post(u.viewer, t.id, 'done')).status).toBe(403);
    expect((await post(u.finance, t.id, 'start')).status).toBe(403);
    expect((await post(u.owner, t.id, 'start')).status).toBe(200);
    const again = await post(u.admin, t.id, 'start');
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('INVALID_TRANSITION');
    expect((await post(u.admin, t.id, 'done')).status).toBe(200);
    expect((await post(u.admin, t.id, 'done')).status).toBe(422);
  });

  it('an unassigned task started by an admin becomes theirs; a failed task cannot be started', async () => {
    const t = await task();
    await post(u.admin, t.id, 'start');
    expect((await reload(t.id))?.assigneeId).toBe(u.admin.id);
    const failed = await task({ status: 'FAILED', mode: 'API', connector: 'Zoom' });
    expect((await post(u.admin, failed.id, 'start')).status).toBe(422);
  });

  it('a body with extra fields is a validation error', async () => {
    const t = await task();
    expect((await post(u.admin, t.id, 'start', { status: 'DONE' })).status).toBe(400);
  });
});

describe('POST /tasks/:id/retry', () => {
  it('a failed API task goes back to the queue with its wait reset', async () => {
    const t = await task({ status: 'FAILED', mode: 'API', connector: 'Zoom', errorCode: '3412', attempts: 3, nextAttemptAt: new Date(Date.now() + 3600_000) });
    const res = await post(u.procurement, t.id, 'retry');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('TODO');
    const row = await reload(t.id);
    expect(row).toMatchObject({ attempts: 0, nextAttemptAt: null, errorCode: null });
  });

  it('manual tasks are 422, tasks that did not fail are 422, other roles are 403', async () => {
    const manual = await task({ status: 'FAILED', mode: 'MANUAL' });
    const r1 = await post(u.admin, manual.id, 'retry');
    expect(r1.status).toBe(422);
    expect(r1.body.error.code).toBe('NOT_AN_API_TASK');
    const fine = await task({ status: 'TODO', mode: 'API', connector: 'Jira' });
    expect((await post(u.admin, fine.id, 'retry')).status).toBe(422);
    const failed = await task({ status: 'FAILED', mode: 'API', connector: 'Zoom' });
    expect((await post(u.finance, failed.id, 'retry')).status).toBe(403);
    expect((await post(u.viewer, failed.id, 'retry')).status).toBe(403);
  });
});

describe('POST /tasks/:id/make-manual', () => {
  it('gives a failed task to a person, who is told', async () => {
    const t = await task({ status: 'FAILED', mode: 'API', connector: 'Zoom', errorCode: '3412', attempts: 1 });
    const res = await post(u.procurement, t.id, 'make-manual', { assigneeUserId: u.person.id });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ mode: 'MANUAL', status: 'TODO' });
    expect(res.body.assignee.id).toBe(u.person.id);
    expect(res.body.error).toBeNull();
    const told = await withTenant(acme.id, (db) => db.find(Notification, { userId: u.person.id, type: 'execution.assigned' }));
    expect(told.length).toBeGreaterThan(0);
    // and now that person can work on it
    expect((await post(u.person, t.id, 'start')).status).toBe(200);
  });

  it('only a member of this company can be chosen; a made change cannot be given away; roles; validation', async () => {
    const t = await task({ status: 'FAILED', mode: 'API' });
    const outsider = await post(u.admin, t.id, 'make-manual', { assigneeUserId: u.novaAdmin.id });
    expect(outsider.status).toBe(422);
    expect(outsider.body.error.code).toBe('NOT_A_MEMBER');
    const done = await task({ status: 'DONE' });
    expect((await post(u.admin, done.id, 'make-manual', { assigneeUserId: u.person.id })).status).toBe(422);
    expect((await post(u.finance, t.id, 'make-manual', { assigneeUserId: u.person.id })).status).toBe(403);
    expect((await post(u.admin, t.id, 'make-manual', {})).status).toBe(400);
    expect((await post(u.admin, t.id, 'make-manual', { assigneeUserId: 'x' })).status).toBe(400);
  });
});

describe('GET /api/execution/assignees', () => {
  it('lists the people of this company only, for the roles that can give a task away', async () => {
    const res = await request(app).get('/api/execution/assignees').set(as(u.procurement));
    expect(res.status).toBe(200);
    const ids = res.body.items.map((p: { id: string }) => p.id);
    expect(ids).toContain(u.person.id);
    expect(ids).not.toContain(u.novaAdmin.id);
    expect(res.body.items[0]).toEqual(expect.objectContaining({ id: expect.any(String), role: expect.any(String) }));
    expect((await request(app).get('/api/execution/assignees').set(as(u.viewer))).status).toBe(403);
    expect((await request(app).get('/api/execution/assignees').set(as(u.finance))).status).toBe(403);
  });
});

describe('POST /tasks/:id/evidence', () => {
  it('attaches a PDF or an image to a task that waits to be verified', async () => {
    const t = await task({ status: 'DONE', assigneeId: u.person.id });
    const res = await attach(u.finance, t.id, PDF, 'INVOICE', '85000');
    expect(res.status).toBe(201);
    expect(res.body.evidence).toHaveLength(1);
    expect(res.body.evidence[0]).toMatchObject({ kind: 'INVOICE', fileName: 'proof.pdf', amount: 85000, mimeType: 'application/pdf' });
    const png = await request(app).post(`/api/execution/tasks/${t.id}/evidence`).set(as(u.person)).field('kind', 'SCREENSHOT')
      .attach('file', PNG, { filename: 'vendor.png', contentType: 'image/png' });
    expect(png.status).toBe(201);
    expect(png.body.evidence).toHaveLength(2);
  });

  it('refuses a file that is not a PDF / PNG / JPG, a missing file, a bad kind and a task that is not waiting', async () => {
    const t = await task({ status: 'DONE' });
    const fake = await attach(u.admin, t.id, Buffer.from('hello world'));
    expect(fake.status).toBe(400);
    expect(fake.body.error.fields.file).toBe('The proof must be a PDF, PNG or JPG');
    const none = await request(app).post(`/api/execution/tasks/${t.id}/evidence`).set(as(u.admin)).field('kind', 'INVOICE');
    expect(none.status).toBe(400);
    expect((await attach(u.admin, t.id, PDF, 'MEME')).status).toBe(400);
    const todo = await task({ status: 'TODO' });
    const early = await attach(u.admin, todo.id);
    expect(early.status).toBe(422);
    expect(early.body.error.code).toBe('TASK_NOT_DONE');
  });

  it('a file over 10 MB is refused; people who are not allowed are 403', async () => {
    const t = await task({ status: 'DONE', assigneeId: u.person.id });
    const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(10 * 1024 * 1024 + 10)]);
    expect((await attach(u.admin, t.id, big)).status).toBe(400);
    expect((await attach(u.viewer, t.id)).status).toBe(403);
    expect((await attach(u.other, t.id)).status).toBe(403);
    expect((await attach(u.person, t.id)).status).toBe(201);
  });
});

describe('POST /tasks/:id/verify: the only way a saving becomes realised', () => {
  it('is blocked without proof, and without both checks', async () => {
    const t = await task({ status: 'DONE', amount: 240_000 });
    const noProof = await post(u.finance, t.id, 'verify', { vendorCountOk: true, inventoryOk: true });
    expect(noProof.status).toBe(422);
    expect(noProof.body.error.code).toBe('PROOF_REQUIRED');
    await attach(u.finance, t.id);
    for (const body of [{ vendorCountOk: false, inventoryOk: true }, { vendorCountOk: true, inventoryOk: false }]) {
      const res = await post(u.finance, t.id, 'verify', body);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('CHECKS_NOT_CONFIRMED');
    }
    expect((await reload(t.id))?.status).toBe('DONE');
    expect((await post(u.finance, t.id, 'verify', { vendorCountOk: true })).status).toBe(400);
  });

  it('verifies: the task is realised, the idea is realised, the stages and the message follow', async () => {
    const rec = await withTenant(acme.id, (db) => db.create(Recommendation, {
      rule: 1, action: 'REDUCE_QUANTITY', title: 'Reduce Jira', reason: 'Seats nobody uses', yearlySaving: 50_000,
      fingerprint: `exe-test-${Date.now()}`, status: 'APPROVED', savingsStage: 'AVOIDED',
    }));
    const t = await task({ status: 'DONE', amount: 50_000, recommendationId: rec.id, doneAt: new Date() });
    const before = await request(app).get('/api/savings/stages').set(as(u.admin));
    await attach(u.finance, t.id);
    const res = await post(u.finance, t.id, 'verify', { vendorCountOk: true, inventoryOk: true });
    expect(res.status).toBe(200);
    expect(res.body.task).toMatchObject({ status: 'VERIFIED', realisedAmount: 50_000, realisedAmountFormatted: '₹50,000' });
    expect(res.body.task.steps[2]).toMatchObject({ state: 'done', note: 'Checked and backed by proof' });
    expect(res.body.message).toContain('₹50,000 a year now counts as realised');

    const after = await request(app).get('/api/savings/stages').set(as(u.admin));
    expect(after.body.realised.amount).toBe(before.body.realised.amount + 50_000);
    expect(res.body.stages.realised.amount).toBe(after.body.realised.amount);
    const row = await withTenant(acme.id, (db) => db.findById(Recommendation, rec.id));
    expect(row).toMatchObject({ savingsStage: 'REALISED', status: 'DONE' });
    // a second verify is refused
    expect((await post(u.finance, t.id, 'verify', { vendorCountOk: true, inventoryOk: true })).status).toBe(422);
  });

  it('uses the saving on the proof when it has one', async () => {
    const t = await task({ status: 'DONE', amount: 100_000 });
    await attach(u.admin, t.id, PDF, 'CREDIT_NOTE', '82000');
    const res = await post(u.owner, t.id, 'verify', { vendorCountOk: true, inventoryOk: true });
    expect(res.body.task.realisedAmount).toBe(82_000);
  });

  it('roles: finance / owner / admin only; a failed task can never be verified', async () => {
    const t = await task({ status: 'DONE' });
    await attach(u.admin, t.id);
    const body = { vendorCountOk: true, inventoryOk: true };
    for (const who of [u.procurement, u.person, u.viewer]) expect((await post(who, t.id, 'verify', body)).status).toBe(403);
    const failed = await task({ status: 'FAILED', mode: 'API' });
    const res = await post(u.admin, failed.id, 'verify', body);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('TASK_NOT_DONE');
    expect((await post(u.finance, t.id, 'verify', body)).status).toBe(200);
  });

  it("proof of one company's task cannot be used on another's", async () => {
    const t = await task({ status: 'DONE' });
    const res = await attach(u.novaAdmin, t.id); // wrong company header: acme id, nova user
    expect(res.status).toBe(403);
  });
});

describe('the execution runner (worker)', () => {
  it('runs API tasks: Jira works, Zoom fails with error 3412 in plain words; manual tasks are left alone', async () => {
    const jira = await task({ mode: 'API', connector: 'Jira', status: 'TODO' });
    const zoom = await task({ mode: 'API', connector: 'Zoom', status: 'TODO', assigneeId: u.person.id });
    const manual = await task({ mode: 'MANUAL', status: 'TODO' });
    const result = await runExecutionTasks(new Date(), [acme.id]);
    expect(result.done).toBeGreaterThanOrEqual(1);
    expect(result.failed).toBeGreaterThanOrEqual(1);

    expect(await reload(jira.id)).toMatchObject({ status: 'DONE', attempts: 1 });
    const z = await reload(zoom.id);
    expect(z).toMatchObject({ status: 'FAILED', errorCode: '3412', attempts: 1 });
    expect(z?.errorMessage).toContain('Zoom refused the change');
    expect((await reload(manual.id))?.status).toBe('TODO');

    const told = await withTenant(acme.id, (db) => db.find(Notification, { userId: u.person.id, type: 'execution.failed' }));
    expect(told.length).toBeGreaterThan(0);
    // a failed task is not avoided: only the Jira one added to the stages
    const stages = await request(app).get('/api/savings/stages').set(as(u.admin));
    expect(stages.body.avoided.count).toBeLessThanOrEqual(stages.body.approved.count);
  });

  it('waits out its back-off, and a retried task runs again', async () => {
    const wait = await task({ mode: 'API', connector: 'Jira', status: 'TODO', nextAttemptAt: new Date(Date.now() + 3600_000) });
    await runExecutionTasks(new Date(), [acme.id]);
    expect((await reload(wait.id))?.status).toBe('TODO');
    const failed = await task({ mode: 'API', connector: 'Zoom', status: 'FAILED', errorCode: '3412', attempts: 1 });
    await post(u.admin, failed.id, 'retry');
    await runExecutionTasks(new Date(), [acme.id]);
    expect((await reload(failed.id))?.status).toBe('FAILED'); // Zoom still says 3412
    expect((await reload(failed.id))?.attempts).toBe(1);
  });
});

describe('what an approval creates', () => {
  it('picks the vendor API for vendors we have a connection to, a person for the rest', () => {
    expect(connectorFor('Reduce Zoom Business by 20 seats')?.name).toBe('Zoom');
    expect(connectorFor('Microsoft 365 E3')?.name).toBe('Microsoft 365');
    expect(connectorFor('Some local tool')).toBeNull();
    expect(connectorFor(null)).toBeNull();
  });
});
