import { notFound, validation } from '../lib/errors';
import { excerpt, helpArticles, searchArticles, type HelpArticle } from '../lib/helpContent';
import type { ListArticlesQuery } from '../validators/help';

// The list is computed in memory, so the cursor is an offset (opaque to clients, like the keyset ones).
const encodeCursor = (offset: number) => Buffer.from(JSON.stringify({ o: offset })).toString('base64url');

function decodeCursor(cursor: string): number {
  try {
    const { o } = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (!Number.isInteger(o) || o < 0) throw new Error();
    return o;
  } catch {
    throw validation({ cursor: 'Invalid cursor' });
  }
}

const summary = (a: HelpArticle, terms: string[]) => ({
  slug: a.slug,
  type: a.type,
  title: a.title,
  minutes: a.minutes,
  order: a.order,
  excerpt: excerpt(a, terms),
});

export function listArticles(q: ListArticlesQuery) {
  const all = searchArticles(helpArticles(), q.q).filter(({ article }) => !q.type || article.type === q.type);
  const offset = q.cursor ? decodeCursor(q.cursor) : 0;
  const page = all.slice(offset, offset + q.limit);
  const next = offset + q.limit;
  return {
    items: page.map(({ article, terms }) => summary(article, terms)),
    nextCursor: next < all.length ? encodeCursor(next) : null,
  };
}

export function getArticle(slug: string) {
  const a = helpArticles().find((x) => x.slug === slug);
  if (!a) throw notFound('Help article not found');
  return { slug: a.slug, type: a.type, title: a.title, minutes: a.minutes, order: a.order, body: a.body };
}
