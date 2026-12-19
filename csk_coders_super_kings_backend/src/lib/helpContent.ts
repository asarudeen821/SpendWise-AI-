import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { env } from '../config/env';

export const HELP_TYPES = ['guide', 'faq', 'glossary'] as const;
export type HelpType = (typeof HELP_TYPES)[number];

export interface HelpArticle {
  slug: string;
  type: HelpType;
  title: string;
  minutes: number;
  order: number;
  /** Markdown, as written. */
  body: string;
  /** Plain text (markdown marks removed), for excerpts. */
  plain: string;
  /** Normalised title / plain body, for matching. */
  nTitle: string;
  nBody: string;
}

const frontMatter = z.strictObject({
  type: z.enum(HELP_TYPES),
  title: z.string().min(1).max(120),
  minutes: z.coerce.number().int().min(1).max(60),
  order: z.coerce.number().int().min(0),
});

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Lowercase, strip accents and punctuation, collapse spaces. */
export const normalise = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Light markdown-to-text: enough for excerpts and matching. */
const toPlain = (md: string) =>
  md
    .replace(/`{1,3}/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s?)/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Parses one file: `---` front matter (key: value lines), then the markdown body. Throws on anything invalid. */
export function parseArticle(file: string, raw: string): HelpArticle {
  const where = path.basename(file);
  const slug = where.replace(/\.md$/, '');
  if (!SLUG.test(slug)) throw new Error(`Help article ${where}: file name must be lowercase-with-hyphens`);

  const text = raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error(`Help article ${where}: missing front matter`);

  const fields: Record<string, string> = {};
  for (const line of m[1].split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const i = line.indexOf(':');
    if (i < 1) throw new Error(`Help article ${where}: bad front matter line "${line}"`);
    fields[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  const parsed = frontMatter.safeParse(fields);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`Help article ${where}: ${issue.path.join('.') || 'front matter'}: ${issue.message}`);
  }

  const body = m[2].trim();
  if (!body) throw new Error(`Help article ${where}: empty body`);
  const plain = toPlain(body);
  return { slug, ...parsed.data, body, plain, nTitle: normalise(parsed.data.title), nBody: normalise(plain) };
}

/** Reads every *.md in dir. Throws on any invalid file, so bad content fails startup and CI. */
export function loadHelpArticles(dir: string): HelpArticle[] {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
  return files.map((f) => parseArticle(f, fs.readFileSync(path.join(dir, f), 'utf8')));
}

export const helpContentDir = () => env.HELP_CONTENT_DIR ?? path.resolve(process.cwd(), 'content', 'help');

let cache: HelpArticle[] | undefined;

/** All articles, loaded once per process. */
export function helpArticles(): HelpArticle[] {
  cache ??= loadHelpArticles(helpContentDir());
  return cache;
}

// ---------------------------------------------------------------- search

const STOP_WORDS = new Set(['a', 'an', 'and', 'are', 'can', 'do', 'does', 'for', 'how', 'i', 'in', 'is', 'it', 'my', 'of', 'on', 'or', 'the', 'to', 'what', 'when', 'why', 'with']);
const TYPE_RANK: Record<HelpType, number> = { guide: 0, faq: 1, glossary: 2 };

const byTypeThenOrder = (a: HelpArticle, b: HelpArticle) =>
  TYPE_RANK[a.type] - TYPE_RANK[b.type] || a.order - b.order || a.title.localeCompare(b.title);

/** Term at a word start: "date" matches "date" and "dates", not "update". */
const hasWord = (text: string, term: string) => new RegExp(`(^| )${term}`).test(text);

export function queryTerms(q: string): string[] {
  const all = normalise(q).split(' ').filter(Boolean);
  const terms = all.filter((t) => !STOP_WORDS.has(t));
  return [...new Set(terms.length ? terms : all)];
}

/**
 * Every term must appear in the title or body. Scoring: whole phrase in title +10, in body +5,
 * each term in title +3, each term in body +1. Ties: type, then order.
 */
export function searchArticles(articles: HelpArticle[], q?: string): { article: HelpArticle; terms: string[] }[] {
  const terms = q ? queryTerms(q) : [];
  if (!terms.length) return [...articles].sort(byTypeThenOrder).map((article) => ({ article, terms }));

  const phrase = terms.join(' ');
  const scored: { article: HelpArticle; score: number }[] = [];
  for (const a of articles) {
    if (!terms.every((t) => hasWord(a.nTitle, t) || hasWord(a.nBody, t))) continue;
    let score = 0;
    if (terms.length > 1 && hasWord(a.nTitle, phrase)) score += 10;
    if (terms.length > 1 && hasWord(a.nBody, phrase)) score += 5;
    for (const t of terms) {
      if (hasWord(a.nTitle, t)) score += 3;
      if (hasWord(a.nBody, t)) score += 1;
    }
    scored.push({ article: a, score });
  }
  return scored
    .sort((x, y) => y.score - x.score || byTypeThenOrder(x.article, y.article))
    .map(({ article }) => ({ article, terms }));
}

/** About `size` characters of plain text around the first match (or the start). */
export function excerpt(a: HelpArticle, terms: string[], size = 160): string {
  const lower = a.plain.toLowerCase();
  const candidates = [terms.join(' '), ...terms].filter(Boolean);
  let at = -1;
  for (const c of candidates) {
    at = lower.indexOf(c);
    if (at >= 0) break;
  }
  if (at < 0 || a.plain.length <= size) {
    return a.plain.length <= size ? a.plain : `${a.plain.slice(0, size).replace(/\s+\S*$/, '')}…`;
  }
  let start = Math.max(0, at - Math.floor(size / 3));
  let end = Math.min(a.plain.length, start + size);
  start = Math.max(0, end - size);
  if (start > 0) start = a.plain.indexOf(' ', start) + 1 || start;
  if (end < a.plain.length) end = a.plain.lastIndexOf(' ', end) > at ? a.plain.lastIndexOf(' ', end) : end;
  return `${start > 0 ? '…' : ''}${a.plain.slice(start, end).trim()}${end < a.plain.length ? '…' : ''}`;
}
