import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import app from '../app';
import { loadHelpArticles, parseArticle } from '../lib/helpContent';
import { bearer, cleanup, closeDb, createCompany, createUser } from './helpers';

type User = Awaited<ReturnType<typeof createUser>>;
let member: User;
let loner: User; // signed in, no company at all
let companyId: string;

const get = (qs: string, user: User = member) => request(app).get(`/api/help/articles${qs}`).set('Authorization', bearer(user));
const slugs = (res: request.Response) => res.body.items.map((x: { slug: string }) => x.slug);

beforeAll(async () => {
  companyId = (await createCompany('help')).id;
  member = await createUser({ memberships: [{ merchantId: companyId, role: 'VIEWER' }] });
  loner = await createUser();
});
afterAll(async () => {
  await cleanup([companyId], [member.id, loner.id]);
  await closeDb();
});

describe('GET /api/help/articles', () => {
  it("search finds 'notice date': the glossary entry first, body-only mentions after it", async () => {
    const res = await get('?q=notice%20date');
    expect(res.status).toBe(200);
    expect(res.body.items[0]).toMatchObject({ slug: 'glossary-notice-date', type: 'glossary', title: 'Notice date', minutes: 1, order: 1 });
    expect(res.body.items[0].excerpt).toMatch(/notice date/i);
    expect(slugs(res)).toEqual(expect.arrayContaining(['reading-savings', 'glossary-renewal']));
    expect(res.body.items[0]).not.toHaveProperty('body'); // the full body comes from /:slug
    for (const item of res.body.items) expect(item.excerpt.toLowerCase()).toContain('notice');
  });

  it('search is case, punctuation and stop-word insensitive; every term must match', async () => {
    expect(slugs(await get('?q=What%20is%20a%20NOTICE-DATE%3F'))[0]).toBe('glossary-notice-date');
    expect(slugs(await get('?q=utilisation'))).toContain('glossary-utilisation');
    expect((await get('?q=notice%20zebra')).body).toEqual({ items: [], nextCursor: null });
  });

  it('without q: every article, guides then FAQs then glossary, each by order; type filters', async () => {
    const res = await get('?limit=100');
    const types = res.body.items.map((x: { type: string }) => x.type);
    expect(res.body.items.length).toBe(9);
    expect(types).toEqual([...types].sort((a: string, b: string) => ['guide', 'faq', 'glossary'].indexOf(a) - ['guide', 'faq', 'glossary'].indexOf(b)));
    expect(res.body.items[0].slug).toBe('getting-started');
    expect(res.body.items[0].excerpt.length).toBeLessThanOrEqual(170);

    const faqs = await get('?type=faq');
    expect(slugs(faqs)).toEqual(['faq-seat-counts', 'faq-who-can-approve']);
    expect(slugs(await get('?type=glossary&q=notice%20date'))).toEqual(['glossary-notice-date', 'glossary-renewal']);
  });

  it('paginates with limit and cursor', async () => {
    const p1 = await get('?limit=4');
    expect(p1.body.items).toHaveLength(4);
    const p2 = await get(`?limit=4&cursor=${p1.body.nextCursor}`);
    const p3 = await get(`?limit=4&cursor=${p2.body.nextCursor}`);
    expect(p3.body.items).toHaveLength(1);
    expect(p3.body.nextCursor).toBeNull();
    const all = [...slugs(p1), ...slugs(p2), ...slugs(p3)];
    expect(new Set(all).size).toBe(9);
  });

  it('needs sign-in but no company; works for a user with no company at all', async () => {
    expect((await request(app).get('/api/help/articles')).status).toBe(401);
    expect((await get('?q=notice%20date', loner)).status).toBe(200);
  });

  it('400 for bad query values', async () => {
    for (const qs of ['?limit=0', '?limit=101', '?type=NOPE', `?q=${'x'.repeat(101)}`, '?cursor=junk']) {
      const res = await get(qs);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });
});

describe('GET /api/help/articles/:slug', () => {
  it('returns the full markdown body; 404 unknown; 400 malformed; 401 signed out', async () => {
    const res = await request(app).get('/api/help/articles/glossary-notice-date').set('Authorization', bearer(member));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ slug: 'glossary-notice-date', type: 'glossary', title: 'Notice date' });
    expect(res.body.body).toContain('renews automatically');
    expect((await request(app).get('/api/help/articles/no-such-article').set('Authorization', bearer(member))).status).toBe(404);
    expect((await request(app).get('/api/help/articles/Bad_Slug!').set('Authorization', bearer(member))).status).toBe(400);
    expect((await request(app).get('/api/help/articles/glossary-notice-date')).status).toBe(401);
  });
});

describe('content loader', () => {
  const md = (front: string, body = 'Some body text.') => `---\n${front}\n---\n${body}\n`;

  it('parses front matter (CRLF too) and rejects invalid files', () => {
    const ok = parseArticle('x-y.md', md('type: faq\r\ntitle: "Hello"\r\nminutes: 2\r\norder: 0').replace(/\n/g, '\r\n'));
    expect(ok).toMatchObject({ slug: 'x-y', type: 'faq', title: 'Hello', minutes: 2, order: 0 });

    expect(() => parseArticle('a.md', 'no front matter')).toThrow(/front matter/);
    expect(() => parseArticle('a.md', md('type: blog\ntitle: T\nminutes: 1\norder: 1'))).toThrow(/type/);
    expect(() => parseArticle('a.md', md('type: faq\ntitle: T\nminutes: abc\norder: 1'))).toThrow(/minutes/);
    expect(() => parseArticle('a.md', md('type: faq\ntitle: T\nminutes: 1\norder: 1\nextra: 1'))).toThrow();
    expect(() => parseArticle('Bad Name.md', md('type: faq\ntitle: T\nminutes: 1\norder: 1'))).toThrow(/file name/);
    expect(() => parseArticle('a.md', md('type: faq\ntitle: T\nminutes: 1\norder: 1', ''))).toThrow(/empty body/);
  });

  it('one bad file fails the whole load', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'help-'));
    try {
      fs.writeFileSync(path.join(dir, 'good.md'), md('type: guide\ntitle: Good\nminutes: 1\norder: 1'));
      expect(loadHelpArticles(dir)).toHaveLength(1);
      fs.writeFileSync(path.join(dir, 'bad.md'), md('type: guide\ntitle: Bad'));
      expect(() => loadHelpArticles(dir)).toThrow(/bad\.md/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the shipped content all loads', () => {
    expect(loadHelpArticles(path.resolve(process.cwd(), 'content', 'help')).length).toBeGreaterThanOrEqual(9);
  });
});
