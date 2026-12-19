import request from 'supertest';
import app from '../app';
import { withTenant } from '../lib/tenant';
import { simplePdf } from '../lib/pdf';
import { App, AuditLog, Contract, ContractFile, Department, Recommendation, Subscription } from '../models';
import type { Role } from '../models/Membership';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;
const u = {} as Record<'admin' | 'procurement' | 'finance' | 'viewer' | 'owner1' | 'owner2' | 'novaAdmin', User>;
const userIds: string[] = [];
let salesId: string;
let ids: Record<'alpha' | 'bravo' | 'charlie' | 'delta', string>;

const as = (user: User, merchantId = acme.id) => ({ Authorization: bearer(user), 'X-Merchant-Id': merchantId });
const list = (user: User, query = '', merchantId = acme.id) => request(app).get(`/api/subscriptions${query}`).set(as(user, merchantId));
const names = (res: { body: { items: { name: string }[] } }) => res.body.items.map((i) => i.name);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

const post = (user: User, body: Record<string, unknown>) => request(app).post('/api/subscriptions').set(as(user)).send(body);
const newSub = (name: string, over: Record<string, unknown> = {}) => ({
  name, vendor: `${name} Inc`, plan: 'Business', seatsPaid: 10, pricePerSeat: 1000, billingCycle: 'YEARLY', ...over,
});
const setUsed = (appId: string, seatsUsed: number) => withTenant(acme.id, (db) => db.updateOne(App, { _id: appId }, { $set: { seatsUsed } }));

/** A small CSV reader that understands quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

beforeAll(async () => {
  acme = await createCompany('subs-acme');
  nova = await createCompany('subs-nova');
  const mk = async (merchantId: string, role: Role) => {
    const x = await createUser({ memberships: [{ merchantId, role }] });
    userIds.push(x.id);
    return x;
  };
  u.admin = await mk(acme.id, 'ADMIN');
  u.procurement = await mk(acme.id, 'PROCUREMENT');
  u.finance = await mk(acme.id, 'FINANCE');
  u.viewer = await mk(acme.id, 'VIEWER');
  u.owner1 = await mk(acme.id, 'APP_OWNER');
  u.owner2 = await mk(acme.id, 'APP_OWNER');
  u.novaAdmin = await mk(nova.id, 'ADMIN');
  salesId = (await withTenant(acme.id, (db) => db.create(Department, { name: 'Sales' }))).id;

  const make = async (name: string, over: Record<string, unknown>) => {
    const res = await post(u.admin, newSub(name, over));
    expect(res.status).toBe(201);
    return res.body.appId as string;
  };
  // Alpha: ₹1 L a year, renews in 30 days, 90 of 100 seats used. Bravo: ₹1.2 L (monthly), 10 of 50 used.
  // Charlie: ₹50,000, not approved, no renewal. Delta: cancelled.
  const alpha = await make('Alpha', { seatsPaid: 100, pricePerSeat: 1000, renewalDate: inDays(30), ownerUserId: u.owner1.id, departmentId: salesId });
  const bravo = await make('Bravo', { seatsPaid: 50, pricePerSeat: 200, billingCycle: 'MONTHLY', renewalDate: inDays(200), ownerUserId: u.owner2.id });
  const charlie = await make('Charlie', { seatsPaid: 10, pricePerSeat: 5000, status: 'NOT_APPROVED', ownerUserId: u.owner1.id });
  const delta = await make('Delta', { seatsPaid: 5, pricePerSeat: 100 });
  await setUsed(alpha, 90);
  await setUsed(bravo, 10);
  await withTenant(acme.id, (db) => db.updateOne(Subscription, { appId: delta }, { $set: { status: 'CANCELLED' } }));
  const sub = (appId: string) => withTenant(acme.id, (db) => db.findOne(Subscription, { appId })).then((s) => s!.id);
  ids = { alpha: await sub(alpha), bravo: await sub(bravo), charlie: await sub(charlie), delta: await sub(delta) };
});
afterAll(async () => {
  await cleanup([acme.id, nova.id], userIds);
  await closeDb();
});

describe('auth and validation', () => {
  it('401 without a token, 400 without a company, 403 for someone outside the company', async () => {
    expect((await request(app).get('/api/subscriptions')).status).toBe(401);
    expect((await request(app).get('/api/subscriptions').set({ Authorization: bearer(u.admin) })).status).toBe(400);
    expect((await list(u.novaAdmin, '', acme.id)).status).toBe(403);
  });

  it('a bad limit, filter, sort, owner or cursor is a 400', async () => {
    for (const q of ['?limit=0', '?limit=101', '?filter=nope', '?sort=price', '?owner=abc', '?cursor=junk']) {
      expect((await list(u.admin, q)).status).toBe(400);
    }
  });

  it("another company sees none of this company's subscriptions", async () => {
    const res = await list(u.novaAdmin, '', nova.id);
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
    expect(res.body.totals).toMatchObject({ apps: 0, yearlyCost: 0 });
  });
});

describe('GET /api/subscriptions', () => {
  it('lists live subscriptions with usage, names and totals; cancelled ones are hidden', async () => {
    const res = await list(u.viewer);
    expect(res.status).toBe(200);
    expect(names(res)).toEqual(['Bravo', 'Alpha', 'Charlie']); // biggest cost first
    expect(res.body.totals).toMatchObject({ apps: 3, yearlyCost: 120_000 + 100_000 + 50_000, yearlyCostFormatted: '₹2.7 L' });
    const alpha = res.body.items.find((i: { name: string }) => i.name === 'Alpha');
    expect(alpha).toMatchObject({
      seatsPaid: 100, seatsUsed30d: 90, usePct: 90, yearlyCost: 100_000, billingCycle: 'YEARLY', status: 'ACTIVE',
      owner: { id: u.owner1.id }, department: { id: salesId, name: 'Sales' }, vendor: { name: 'Alpha Inc' },
    });
    const bravo = res.body.items.find((i: { name: string }) => i.name === 'Bravo');
    expect(bravo).toMatchObject({ yearlyCost: 120_000, pricePerSeat: 200, billingCycle: 'MONTHLY', usePct: 20, attention: { kind: 'low' } });
    expect(res.body.counts).toEqual({
      all: 3, renew60: 1, lowUse: 1, notApproved: 1, cancelled: 1, needsLook: 3, renewingSoon: 1, overlapping: 0,
    });
  });

  it('filters: renew60, lowUse, notApproved, status, department, owner and search', async () => {
    expect(names(await list(u.admin, '?filter=renew60'))).toEqual(['Alpha']);
    expect(names(await list(u.admin, '?filter=lowUse'))).toEqual(['Bravo']);
    expect(names(await list(u.admin, '?filter=notApproved'))).toEqual(['Charlie']);
    expect(names(await list(u.admin, '?status=CANCELLED'))).toEqual(['Delta']);
    expect(names(await list(u.admin, `?dept=${salesId}`))).toEqual(['Alpha']);
    expect(names(await list(u.admin, '?dept=sales'))).toEqual(['Alpha']);
    expect(names(await list(u.admin, `?owner=${u.owner1.id}`)).sort()).toEqual(['Alpha', 'Charlie']);
    expect(names(await list(u.admin, '?search=bravo%20inc'))).toEqual(['Bravo']);
    expect(names(await list(u.admin, '?search=%25'))).toEqual([]); // a percent sign is text, not a wildcard
    const narrowed = await list(u.admin, '?filter=lowUse');
    expect(narrowed.body.totals).toMatchObject({ apps: 1, yearlyCost: 120_000 });
    expect(narrowed.body.counts.all).toBe(3); // the chips do not narrow
  });

  it('sorts by cost (biggest first), renewal (soonest first, none last) and name; dir flips it', async () => {
    expect(names(await list(u.admin, '?sort=cost'))).toEqual(['Bravo', 'Alpha', 'Charlie']);
    expect(names(await list(u.admin, '?sort=cost&dir=asc'))).toEqual(['Charlie', 'Alpha', 'Bravo']);
    expect(names(await list(u.admin, '?sort=renewal'))).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(names(await list(u.admin, '?sort=name'))).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(names(await list(u.admin, '?sort=name&dir=desc'))).toEqual(['Charlie', 'Bravo', 'Alpha']);
  });

  it('pages with a cursor, in the same order, without repeats', async () => {
    for (const sort of ['cost', 'renewal', 'name']) {
      const whole = names(await list(u.admin, `?sort=${sort}`));
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 5; i++) {
        const res: request.Response = await list(u.admin, `?sort=${sort}&limit=1${cursor ? `&cursor=${cursor}` : ''}`);
        expect(res.status).toBe(200);
        seen.push(...names(res));
        cursor = res.body.nextCursor;
        if (!cursor) break;
      }
      expect(seen).toEqual(whole);
    }
  });

  it('apps that have no subscription yet get one the first time the list is read', async () => {
    const plain = await withTenant(acme.id, (db) => db.create(App, { name: 'Legacy', annualCost: 80_000, seatsPurchased: 8, seatsUsed: 8 }));
    const res = await list(u.admin, '?search=legacy');
    expect(res.body.items[0]).toMatchObject({ appId: plain.id, plan: 'Standard', seatsPaid: 8, yearlyCost: 80_000, source: 'IMPORT', pricePerSeat: 10_000 });
    expect((await list(u.admin, '?search=legacy')).body.items).toHaveLength(1); // not created twice
  });
});

describe('POST /api/subscriptions', () => {
  it('only Owner, Admin and Procurement can add one (403); bad input is a 400', async () => {
    for (const who of [u.viewer, u.finance, u.owner1]) expect((await post(who, newSub('Nope'))).status).toBe(403);
    const empty = await post(u.admin, { name: '' });
    expect(empty.status).toBe(400);
    expect(empty.body.error.fields.name).toBeDefined();
    expect((await post(u.admin, newSub('Sneaky', { merchantId: nova.id }))).status).toBe(400);
    expect((await post(u.admin, newSub('Zero', { seatsPaid: 0 }))).status).toBe(400);
    expect((await post(u.admin, newSub('BadCycle', { billingCycle: 'WEEKLY' }))).status).toBe(400);
  });

  it('creates the app and vendor, works out the yearly cost, audits it and tells the owner', async () => {
    const res = await post(u.procurement, newSub('Zoom', {
      vendor: 'Zoom Inc.', seatsPaid: 20, pricePerSeat: 500, billingCycle: 'MONTHLY', renewalDate: inDays(90),
      ownerUserId: u.owner2.id, departmentId: salesId, contractFileName: 'zoom.pdf',
    }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Zoom', yearlyCost: 120_000, billingCycle: 'MONTHLY', status: 'ACTIVE', source: 'MANUAL', owner: { id: u.owner2.id } });
    const audits = await withTenant(acme.id, (db) => db.find(AuditLog, { entityId: res.body.id }));
    expect(audits.map((a) => a.action)).toEqual(['subscription.create']);
    expect(await withTenant(acme.id, (db) => db.count(App, { name: 'Zoom' }))).toBe(1);

    // "Zoom" matches the vendor made above, so a second app does not make a second vendor
    const again = await post(u.admin, newSub('Zoom Rooms', { vendor: 'Zoom' }));
    expect(again.status).toBe(201);
    expect(again.body.vendor.id).toBe(res.body.vendor.id);
  });

  it('409 for an app that already has a subscription; 400 for an owner or department from elsewhere', async () => {
    expect((await post(u.admin, newSub('Alpha'))).status).toBe(409);
    const bad = await post(u.admin, newSub('Elsewhere', { ownerUserId: u.novaAdmin.id, departmentId: '00000000-0000-4000-8000-000000000000' }));
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields).toMatchObject({ ownerUserId: expect.any(String), departmentId: expect.any(String) });
  });
});

describe('PATCH /api/subscriptions/bulk', () => {
  it("an app owner can change apps they own, but never someone else's (all or none)", async () => {
    const own = await request(app).patch('/api/subscriptions/bulk').set(as(u.owner1)).send({ ids: [ids.alpha, ids.charlie], departmentId: salesId });
    expect(own.status).toBe(200);
    expect(own.body).toEqual({ updated: 2 });

    const mixed = await request(app).patch('/api/subscriptions/bulk').set(as(u.owner1)).send({ ids: [ids.charlie, ids.bravo], ownerUserId: u.owner1.id });
    expect(mixed.status).toBe(403);
    const after = await withTenant(acme.id, (db) => db.findById(Subscription, ids.bravo));
    expect(after!.ownerUserId).toBe(u.owner2.id); // nothing changed
  });

  it('viewers and finance get 403; unknown ids are 404; empty or unknown fields are 400', async () => {
    const body = { ids: [ids.alpha], departmentId: salesId };
    for (const who of [u.viewer, u.finance]) expect((await request(app).patch('/api/subscriptions/bulk').set(as(who)).send(body)).status).toBe(403);
    expect((await request(app).patch('/api/subscriptions/bulk').set(as(u.admin)).send({ ids: ['00000000-0000-4000-8000-000000000000'], departmentId: salesId })).status).toBe(404);
    expect((await request(app).patch('/api/subscriptions/bulk').set(as(u.admin)).send({ ids: [ids.alpha] })).status).toBe(400);
    expect((await request(app).patch('/api/subscriptions/bulk').set(as(u.admin)).send({ ids: [], ownerUserId: u.owner1.id })).status).toBe(400);
    expect((await request(app).patch('/api/subscriptions/bulk').set(as(u.admin)).send({ ...body, cost: 1 })).status).toBe(400);
  });

  it('a new owner also moves the app and its open ideas, is audited and is told', async () => {
    await withTenant(acme.id, (db) =>
      db.create(Recommendation, {
        appId: undefined, rule: 1, action: 'REDUCE_QUANTITY', title: 'Idea', reason: 'r', evidence: ['a', 'b'], yearlySaving: 1000, fingerprint: 'bulk-test',
      }),
    );
    const appId = (await withTenant(acme.id, (db) => db.findById(Subscription, ids.charlie)))!.appId;
    await withTenant(acme.id, (db) => db.updateOne(Recommendation, { fingerprint: 'bulk-test' }, { $set: { appId } }));

    const res = await request(app).patch('/api/subscriptions/bulk').set(as(u.procurement)).send({ ids: [ids.charlie], ownerUserId: u.owner2.id });
    expect(res.status).toBe(200);
    const row = await withTenant(acme.id, async (db) => ({
      app: await db.findById(App, appId),
      rec: await db.findOne(Recommendation, { fingerprint: 'bulk-test' }),
      audits: await db.find(AuditLog, { action: 'subscription.bulk_update' }),
    }));
    expect(row.app!.ownerUserId).toBe(u.owner2.id);
    expect(row.rec!.ownerUserId).toBe(u.owner2.id);
    expect(row.audits.length).toBeGreaterThanOrEqual(1);
    expect((await list(u.admin, `?owner=${u.owner2.id}`)).body.items.some((i: { name: string }) => i.name === 'Charlie')).toBe(true);
  });
});

describe('GET /api/subscriptions/export.csv', () => {
  beforeAll(async () => {
    await withTenant(acme.id, async (db) => {
      const extraApps = await db.find(App, { name: { $in: ['Legacy', 'Zoom', 'Zoom Rooms', '=HYPERLINK("http://x")'] } });
      if (extraApps.length) {
        await db.deleteMany(Subscription, { appId: { $in: extraApps.map((a) => a.id) } });
        await db.deleteMany(App, { _id: { $in: extraApps.map((a) => a.id) } });
      }
      const charlieSub = await db.findById(Subscription, ids.charlie);
      if (charlieSub) {
        await db.updateOne(Subscription, { _id: ids.charlie }, { $set: { ownerUserId: u.owner1.id, departmentId: null } });
        await db.updateOne(App, { _id: charlieSub.appId }, { $set: { ownerUserId: u.owner1.id } });
      }
    });
  });

  const csv = (user: User, query = '') => request(app).get(`/api/subscriptions/export.csv${query}`).set(as(user)).buffer(true).parse((r, cb) => {
    let data = '';
    r.setEncoding('utf8');
    r.on('data', (c) => (data += c));
    r.on('end', () => cb(null, data));
  });

  /** Every page of the list, in order. */
  async function everyRow(query: string) {
    const out: { name: string }[] = [];
    let cursor: string | null = null;
    do {
      const res: request.Response = await list(u.admin, `?${query}&limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      out.push(...res.body.items);
      cursor = res.body.nextCursor;
    } while (cursor);
    return out;
  }

  it('has the same rows, in the same order, as the list', async () => {
    const res = await csv(u.viewer, '?sort=name');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    const [header, ...rows] = parseCsv(res.body as string).filter((r) => r.length > 1);
    expect(header![0]).toBe('App');
    expect(header).toHaveLength(13);
    const expected = await everyRow('sort=name');
    expect(rows.map((r) => r[0])).toEqual(expected.map((i) => i.name));
    expect(rows.length).toBeGreaterThanOrEqual(3);
  });

  it('follows the filter, and shows money and use the same way as the list', async () => {
    const res = await csv(u.admin, '?filter=lowUse');
    const rows = parseCsv(res.body as string).filter((r) => r.length > 1).slice(1);
    expect(rows).toHaveLength(1);
    const lowUse = (await list(u.admin, '?filter=lowUse')).body.items[0];
    expect(rows[0]).toEqual([
      lowUse.name, lowUse.vendor.name, lowUse.plan, '', lowUse.owner.name, String(lowUse.seatsPaid), String(lowUse.seatsUsed30d),
      String(lowUse.usePct), String(lowUse.pricePerSeat), lowUse.billingCycle, String(lowUse.yearlyCost), lowUse.renewalDate ?? '', lowUse.status,
    ]);
  });

  it('is open to every role, 400 for a bad filter, and another company only gets its own rows', async () => {
    expect((await csv(u.viewer)).status).toBe(200);
    expect((await csv(u.admin, '?filter=nope')).status).toBe(400);
    const theirs = await request(app).get('/api/subscriptions/export.csv').set(as(u.novaAdmin, nova.id));
    expect(theirs.status).toBe(200);
    expect(theirs.text.trim().split('\n')).toHaveLength(1); // the header only
  });

  it('does not let a spreadsheet run a name that starts like a formula', async () => {
    expect((await post(u.admin, newSub('=HYPERLINK("http://x")', { vendor: 'Formula Co' }))).status).toBe(201);
    try {
      const text = (await csv(u.admin)).body as string;
      expect(text).toContain(`"'=HYPERLINK(""http://x"")"`);
    } finally {
      await withTenant(acme.id, async (db) => {
        const hyper = await db.findOne(App, { name: '=HYPERLINK("http://x")' });
        if (hyper) {
          await db.deleteMany(Subscription, { appId: hyper.id });
          await db.deleteOne(App, { _id: hyper.id });
        }
      });
    }
  });
});

describe('chip counts follow the search, department and owner (not the chip)', () => {
  it('narrows every count to the search, but leaves the chip you picked alone', async () => {
    const all = await list(u.admin);
    expect(all.body.counts).toMatchObject({ all: 3, needsLook: 3, renewingSoon: 1, overlapping: 0, cancelled: 1 });

    const bravo = await list(u.admin, '?search=bravo');
    expect(names(bravo)).toEqual(['Bravo']);
    expect(bravo.body.counts).toMatchObject({ all: 1, needsLook: 1, renewingSoon: 0, overlapping: 0, cancelled: 0 });

    // Delta is the only cancelled app, so searching for it shows it under Cancelled
    const delta = await list(u.admin, '?search=delta');
    expect(delta.body.counts).toMatchObject({ all: 0, cancelled: 1 });

    const owned = await list(u.admin, `?owner=${u.owner1.id}&filter=renew60`);
    expect(names(owned)).toEqual(['Alpha']);
    expect(owned.body.counts).toMatchObject({ all: 2, needsLook: 2, renewingSoon: 1 }); // Alpha and Charlie; the chip is not applied
    expect((await list(u.admin, '?search=zzz')).body.counts).toMatchObject({ all: 0, needsLook: 0, renewingSoon: 0, overlapping: 0, cancelled: 0 });
  });

  it('needsLook and overlap work as filters, and an open CONSOLIDATE idea makes an app overlap', async () => {
    expect(names(await list(u.admin, '?filter=needsLook')).sort()).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(names(await list(u.admin, '?filter=overlap'))).toEqual([]);
    const alphaApp = (await withTenant(acme.id, (db) => db.findById(Subscription, ids.alpha)))!.appId;
    const rec = await withTenant(acme.id, (db) =>
      db.create(Recommendation, {
        appId: alphaApp, rule: 2, action: 'CONSOLIDATE', title: 'Overlaps another tool', reason: 'r', evidence: ['a'], yearlySaving: 1000, fingerprint: 'subs-overlap',
      }),
    );
    try {
      expect(names(await list(u.admin, '?filter=overlap'))).toEqual(['Alpha']);
      const res = await list(u.admin);
      expect(res.body.counts).toMatchObject({ overlapping: 1, needsLook: 3 });
      expect(res.body.items.find((i: { name: string }) => i.name === 'Alpha').attention.kind).toBe('overlap');
      expect((await list(u.novaAdmin, '?filter=overlap', nova.id)).body.items).toEqual([]);
    } finally {
      await withTenant(acme.id, (db) => db.deleteOne(Recommendation, { _id: rec.id }));
    }
  });

  it('export.csv takes the same filters: search, department, owner and the new chips', async () => {
    const rows = async (q: string) => {
      const res = await request(app).get(`/api/subscriptions/export.csv${q}`).set(as(u.admin)).buffer(true).parse((r, cb) => {
        let data = '';
        r.setEncoding('utf8');
        r.on('data', (c) => (data += c));
        r.on('end', () => cb(null, data));
      });
      expect(res.status).toBe(200);
      return parseCsv(res.body as string).slice(1).filter((r) => r.length > 1).map((r) => r[0]);
    };
    expect(await rows('?search=bravo')).toEqual(['Bravo']);
    expect(await rows(`?owner=${u.owner1.id}`)).toEqual(expect.arrayContaining(['Alpha', 'Charlie']));
    expect(await rows('?dept=sales')).toEqual(['Alpha']);
    expect((await rows('?filter=needsLook')).sort()).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(await rows('?status=CANCELLED')).toEqual(['Delta']);
  });
});

describe('POST /api/subscriptions with a contract file', () => {
  const pdf = simplePdf('Figma order form', ['Seats: 10']);
  const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('....word/document.xml....')]);
  const multipart = (user: User, body: Record<string, unknown>, file?: { data: Buffer; name: string; type: string }, merchantId = acme.id) => {
    const req = request(app).post('/api/subscriptions').set(as(user, merchantId)).field('data', JSON.stringify(body));
    return file ? req.attach('contract', file.data, { filename: file.name, contentType: file.type }) : req;
  };
  const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
    const chunks: Buffer[] = [];
    (res as unknown as NodeJS.ReadableStream).on('data', (c: Buffer) => chunks.push(c));
    (res as unknown as NodeJS.ReadableStream).on('end', () => cb(null, Buffer.concat(chunks)));
  };

  it('stores the file on a new contract linked to the subscription, and Acme can open it', async () => {
    const res = await multipart(u.procurement, newSub('Figma', { renewalDate: inDays(200) }), { data: pdf, name: 'Figma order form.pdf', type: 'application/pdf' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Figma', contract: { fileName: 'Figma order form.pdf' } });

    const contract = await withTenant(acme.id, (db) => db.findById(Contract, res.body.contract.id));
    expect(contract).toMatchObject({ appId: res.body.appId, vendorId: res.body.vendor.id, endDate: inDays(200) });
    expect(Number(contract!.value)).toBe(10_000); // 10 seats at ₹1,000 a year
    expect(contract!.fileKey).toBeTruthy();
    const stored = await withTenant(acme.id, (db) => db.findById(ContractFile, contract!.fileKey!));
    expect(Buffer.compare(stored!.data, pdf)).toBe(0);
    expect(stored!.mimeType).toBe('application/pdf');

    const audit = await withTenant(acme.id, (db) => db.find(AuditLog, { entityId: res.body.id }));
    expect(audit.map((a) => a.action)).toEqual(['subscription.create']);
    expect(audit[0]!.meta).toMatchObject({ contractId: contract!.id });

    const link = await request(app).get(`/api/contracts/${contract!.id}/file?as=json`).set(as(u.viewer));
    expect(link.status).toBe(200);
    const file = await request(app).get(link.body.url).buffer(true).parse(binary);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(Buffer.compare(Buffer.from(file.body), pdf)).toBe(0);
  });

  it("another company cannot get the contract: not by id, not by the same link, not by a link signed for them", async () => {
    const made = await multipart(u.admin, newSub('Canva'), { data: pdf, name: 'canva.pdf', type: 'application/pdf' });
    expect(made.status).toBe(201);
    const contractId = made.body.contract.id as string;
    const link = await request(app).get(`/api/contracts/${contractId}/file?as=json`).set(as(u.viewer));
    const token = (link.body.url as string).split('/').pop()!;

    expect((await request(app).get(`/api/contracts/${contractId}/file`).set(as(u.novaAdmin, nova.id))).status).toBe(404);
    expect((await request(app).get(`/api/contracts/${contractId}`).set(as(u.novaAdmin, nova.id))).status).toBe(404);
    expect((await list(u.novaAdmin, '?search=canva', nova.id)).body.items).toEqual([]);
    // a link whose payload was changed to point at Nova no longer matches its signature
    const [payload, sig] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload!, 'base64url').toString('utf8'));
    const edited = Buffer.from(JSON.stringify({ ...claims, m: nova.id })).toString('base64url');
    expect((await request(app).get(`/api/contract-files/${edited}.${sig}`)).status).toBe(404);
  });

  it('accepts a Word file and serves it back as Word', async () => {
    const res = await multipart(u.admin, newSub('Loom'), { data: docx, name: 'loom terms.docx', type: 'application/octet-stream' });
    expect(res.status).toBe(201);
    expect(res.body.contract.fileName).toBe('loom terms.docx');
    const link = await request(app).get(`/api/contracts/${res.body.contract.id}/file?as=json`).set(as(u.viewer));
    const file = await request(app).get(link.body.url).buffer(true).parse(binary);
    expect(file.headers['content-type']).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  });

  it('multipart without a file still adds the subscription, with no contract', async () => {
    const res = await multipart(u.admin, newSub('Pitch'));
    expect(res.status).toBe(201);
    expect(res.body.contract).toBeNull();
  });

  it('400 for a file that is not a PDF or Word, bad data or a bad field; 403 for the wrong role (nothing is stored)', async () => {
    const text = await multipart(u.admin, newSub('NotPdf'), { data: Buffer.from('hello'), name: 'x.pdf', type: 'application/pdf' });
    expect(text.status).toBe(400);
    expect(text.body.error.fields.contract).toMatch(/PDF or Word/);
    const bad = await multipart(u.admin, { name: '' }, { data: pdf, name: 'a.pdf', type: 'application/pdf' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.name).toBeDefined();
    const broken = await request(app).post('/api/subscriptions').set(as(u.admin)).field('data', '{nope');
    expect(broken.status).toBe(400);
    expect((await multipart(u.viewer, newSub('Nope2'), { data: pdf, name: 'a.pdf', type: 'application/pdf' })).status).toBe(403);
    expect(await withTenant(acme.id, (db) => db.count(App, { name: { $in: ['NotPdf', 'Nope2'] } }))).toBe(0);
  });

  it('413-sized files are refused with a 400 naming the 20 MB limit', async () => {
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(20 * 1024 * 1024 + 10)]);
    const res = await multipart(u.admin, newSub('Huge'), { data: big, name: 'huge.pdf', type: 'application/pdf' });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.contract).toMatch(/20 MB/);
  });
});

describe('POST /api/imports/subscriptions', () => {
  it('is the import pipeline: an admin checks a CSV, with a row error, then commits the good rows', async () => {
    const csv = ['app,vendor,annualCost,seatsPurchased,renewalDate', 'Imported One,Vendor A,120000,10,2027-03-31', ',Vendor B,5000,5,2027-01-01'].join('\n');
    const res = await request(app).post('/api/imports/subscriptions').set(as(u.admin)).attach('file', Buffer.from(csv), { filename: 'apps.csv', contentType: 'text/csv' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ rowCount: 2, readyCount: 1, goodRows: 1 });
    expect(res.body.rows.find((r: { problem: string | null }) => r.problem)).toMatchObject({ problem: 'App name is missing' });
    const done = await request(app).post(`/api/imports/${res.body.importId}/commit`).set(as(u.admin)).send({});
    expect(done.status).toBe(200);
    expect(await withTenant(acme.id, (db) => db.count(App, { name: 'Imported One' }))).toBe(1);
    expect((await request(app).post('/api/imports/subscriptions').set(as(u.viewer)).attach('file', Buffer.from(csv), 'a.csv')).status).toBe(403);
  });
});
