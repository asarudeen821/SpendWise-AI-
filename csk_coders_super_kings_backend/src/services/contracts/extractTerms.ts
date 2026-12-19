import { z } from 'zod';
import { generateJson, type AiConfig, type AiSource } from '../../lib/ai';
import { env } from '../../config/env';

/*
 * Turning a contract's text into its terms: the AI first (Gemini / Groq through lib/ai), checked with zod,
 * and a rules fallback (patterns for dates, notice, price per seat, seats, auto-renew) at confidence 0.5.
 * Pure apart from the AI call, so it is easy to test.
 */

export const FIELD_KEYS = [
  'vendor', 'app', 'startDate', 'endDate', 'renewalDate', 'noticeDays', 'pricePerSeat', 'currency', 'seats', 'autoRenew',
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

/** Below this the screen tags the value "Check this". */
export const HIGH_CONFIDENCE = 0.7;
/** What the rules fallback is sure of. */
export const RULES_CONFIDENCE = 0.5;

export interface FoundField<T> {
  value: T | null;
  /** 0..1 */
  confidence: number;
  flag: 'HIGH' | 'CHECK';
  /** Up to 160 characters of the document around the value. */
  quote: string | null;
  /** 1-based page the value was found on. */
  page: number | null;
}

export interface FoundFields {
  vendor: FoundField<string>;
  app: FoundField<string>;
  startDate: FoundField<string>;
  endDate: FoundField<string>;
  renewalDate: FoundField<string>;
  noticeDays: FoundField<number>;
  pricePerSeat: FoundField<number>;
  currency: FoundField<string>;
  seats: FoundField<number>;
  autoRenew: FoundField<boolean>;
}

type Raw = { value: unknown; confidence: number; quote: string | null; page: number | null };
type RawFields = Partial<Record<FieldKey, Raw>>;

/* ---------- small helpers ---------- */

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/** 'YYYY-MM-DD' when y-m-d is a real date, else null. */
export function isoOf(y: number, m: number, d: number): string | null {
  if (!(y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === iso ? iso : null;
}

export const isIsoDate = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && isoOf(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10)) === s;

export const addDaysIso = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const toNumber = (s: string) => Number(s.replace(/,/g, ''));

/** About 160 characters of the page around a match, on one line. */
export function quoteAround(text: string, index: number, length: number): string {
  const from = Math.max(0, index - 60);
  const to = Math.min(text.length, index + length + 80);
  const core = text.slice(from, to).replace(/\s+/g, ' ').trim();
  return `${from > 0 ? '…' : ''}${core.slice(0, 160)}${to < text.length ? '…' : ''}`;
}

/* ---------- rules fallback ---------- */

const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_PATTERNS: { re: RegExp; parse: (m: RegExpExecArray) => string | null }[] = [
  // 3 Jan 2026, 3rd January, 2026
  { re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH}\\.?,?\\s+(\\d{4})\\b`, 'gi'), parse: (m) => isoOf(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]) },
  // January 3, 2026
  { re: new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi'), parse: (m) => isoOf(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]) },
  // 2026-01-03
  { re: /\b(\d{4})-(\d{2})-(\d{2})\b/g, parse: (m) => isoOf(+m[1], +m[2], +m[3]) },
  // 03/01/2026 or 03.01.2026: day first, as in India
  { re: /\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g, parse: (m) => isoOf(+m[3], +m[2], +m[1]) },
];

interface DateHit { iso: string; index: number; length: number; page: number }

function datesOn(text: string, page: number): DateHit[] {
  const hits: DateHit[] = [];
  for (const { re, parse } of DATE_PATTERNS) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const iso = parse(m);
      if (iso && !hits.some((h) => h.index === m!.index)) hits.push({ iso, index: m.index, length: m[0].length, page });
    }
  }
  return hits.sort((a, b) => a.index - b.index);
}

/** The first match of `re` over the pages, as a raw field. */
function firstMatch<T>(pages: string[], re: RegExp, value: (m: RegExpExecArray) => T | null): Raw | undefined {
  for (const [i, text] of pages.entries()) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const v = value(m);
      if (v !== null && v !== undefined) {
        return { value: v, confidence: RULES_CONFIDENCE, quote: quoteAround(text, m.index, m[0].length), page: i + 1 };
      }
      if (!re.global) break;
    }
  }
  return undefined;
}

const cleanName = (s: string) => s.replace(/\s+/g, ' ').replace(/[.,;:]+$/, '').trim().slice(0, 120) || null;

/** The terms a few patterns can find, each at confidence 0.5. `pages` is the text of each page. */
export function rulesExtract(pages: string[]): RawFields {
  const out: RawFields = {};
  const raw = (h: DateHit): Raw => ({ value: h.iso, confidence: RULES_CONFIDENCE, quote: quoteAround(pages[h.page - 1], h.index, h.length), page: h.page });

  out.vendor = firstMatch(pages, /^[ \t]*(?:vendor|supplier|provider|licensor|seller)\s*[:-]\s*(.+)$/gim, (m) => cleanName(m[1]));
  out.app = firstMatch(pages, /^[ \t]*(?:product|service|subscription|software|plan|application)\s*[:-]\s*(.+)$/gim, (m) => cleanName(m[1]));

  // Start and end: a "<date> to <date>" range first, else the earliest and the latest dates in the document.
  const all = pages.flatMap((t, i) => datesOn(t, i + 1));
  let start: DateHit | undefined;
  let end: DateHit | undefined;
  for (const [i, text] of pages.entries()) {
    const hits = all.filter((h) => h.page === i + 1);
    for (let k = 0; k + 1 < hits.length && !start; k++) {
      const between = text.slice(hits[k].index + hits[k].length, hits[k + 1].index);
      if (/^\s*(?:to|until|till|through|thru|-|–|—)\s*$/i.test(between) && hits[k + 1].iso > hits[k].iso) {
        [start, end] = [hits[k], hits[k + 1]];
      }
    }
    if (start) break;
  }
  if (!start && all.length >= 2) {
    const sorted = [...all].sort((a, b) => a.iso.localeCompare(b.iso));
    [start, end] = [sorted[0], sorted[sorted.length - 1]];
    if (start.iso === end.iso) [start, end] = [undefined, undefined];
  }
  if (start && end) {
    out.startDate = raw(start);
    out.endDate = raw(end);
  }

  // A labelled renewal date, else the day after the end date.
  for (const [i, text] of pages.entries()) {
    const re = /renewal\s+date\s*[:-]?\s*/gi;
    for (let m = re.exec(text); m && !out.renewalDate; m = re.exec(text)) {
      const after = datesOn(text, i + 1).find((h) => h.index === m!.index + m![0].length);
      if (after) out.renewalDate = raw(after);
    }
  }
  if (!out.renewalDate && out.endDate) {
    out.renewalDate = { ...out.endDate, value: addDaysIso(out.endDate.value as string, 1) };
  }

  out.noticeDays =
    firstMatch(pages, /\b(\d{1,3})\s*(?:\(\w+\)\s*)?(?:calendar\s+)?days?['’]?\s+(?:prior\s+|advance\s+)?(?:written\s+)?notice/gi, (m) => +m[1]) ??
    firstMatch(pages, /notice\s+(?:period\s+)?(?:of\s+)?(\d{1,3})\s*days/gi, (m) => +m[1]);

  out.pricePerSeat = firstMatch(
    pages,
    /(₹|INR|Rs\.?|\$|USD|€|EUR)\s*([\d,]+(?:\.\d{1,2})?)\s*(?:\/|per|a|each)\s*(?:seat|user|licen[cs]e)/gi,
    (m) => toNumber(m[2]),
  );
  out.currency = firstMatch(pages, /(₹|INR|Rs\.?|\$|USD|€|EUR)\s*[\d,]+/gi, (m) =>
    /₹|INR|Rs/i.test(m[1]) ? 'INR' : /\$|USD/i.test(m[1]) ? 'USD' : 'EUR',
  );
  out.seats =
    firstMatch(pages, /\b(?:seats|users|licen[cs]es|quantity)\s*[:-]\s*([\d,]+)/gi, (m) => toNumber(m[1])) ??
    firstMatch(pages, /\b([\d,]+)\s+(?:named\s+|active\s+)?(?:seats|users|licen[cs]es)\b/gi, (m) => toNumber(m[1]));

  out.autoRenew =
    firstMatch(pages, /(?:will\s+not|does\s+not|shall\s+not|won['’]t|no)\s+(?:auto(?:matically)?[-\s]?)?renew(?:al)?\s*(?:automatically)?/gi, () => false) ??
    firstMatch(pages, /renews?\s+automatically|auto(?:matic(?:ally)?)?[-\s]?renew(?:s|al|ing)?/gi, () => true);

  return out;
}

/* ---------- checking a value (AI or rules) ---------- */

/** A number, or a string like "2,450" / "30" (models sometimes quote numbers). */
const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && /^\s*[\d,]+(\.\d+)?\s*$/.test(v)) return toNumber(v.trim());
  return null;
};

const CHECKS: Record<FieldKey, (v: unknown) => unknown> = {
  vendor: (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : null),
  app: (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : null),
  startDate: (v) => (isIsoDate(v) ? v : null),
  endDate: (v) => (isIsoDate(v) ? v : null),
  renewalDate: (v) => (isIsoDate(v) ? v : null),
  noticeDays: (v) => {
    const n = num(v);
    return n !== null && Number.isInteger(n) && n >= 0 && n <= 365 ? n : null;
  },
  pricePerSeat: (v) => {
    const n = num(v);
    return n !== null && n > 0 && n < 1e9 ? Math.round(n * 100) / 100 : null;
  },
  currency: (v) => (typeof v === 'string' && /^[A-Z]{3}$/.test(v.trim().toUpperCase()) ? v.trim().toUpperCase() : null),
  seats: (v) => {
    const n = num(v);
    return n !== null && Number.isInteger(n) && n > 0 && n <= 1_000_000 ? n : null;
  },
  autoRenew: (v) => (typeof v === 'boolean' ? v : v === 'true' ? true : v === 'false' ? false : null),
};

const blank = (): FoundField<never> => ({ value: null, confidence: 0, flag: 'CHECK', quote: null, page: null });

/**
 * Every field checked and tagged: a value that doesn't pass its check is dropped (confidence 0), an end date
 * on or before the start date drops both, and anything under 0.7 (or empty) is flagged CHECK.
 * A field the AI left empty is taken from the rules, at their 0.5.
 */
export function finishFields(primary: RawFields, rules: RawFields = {}, pageCount = Infinity): FoundFields {
  const out = {} as Record<FieldKey, FoundField<unknown>>;
  for (const key of FIELD_KEYS) {
    const pick = (r: Raw | undefined) => {
      if (!r) return null;
      const value = CHECKS[key](r.value);
      return value === null ? null : { ...r, value };
    };
    const chosen = pick(primary[key]) ?? pick(rules[key]);
    if (!chosen) {
      out[key] = blank();
      continue;
    }
    const confidence = Math.max(0, Math.min(1, Number.isFinite(chosen.confidence) ? chosen.confidence : 0));
    const page = chosen.page !== null && Number.isInteger(chosen.page) && chosen.page >= 1 && chosen.page <= pageCount ? chosen.page : null;
    const quote = typeof chosen.quote === 'string' && chosen.quote.trim() ? chosen.quote.replace(/\s+/g, ' ').trim().slice(0, 160) : null;
    out[key] = { value: chosen.value, confidence, flag: confidence < HIGH_CONFIDENCE ? 'CHECK' : 'HIGH', quote, page };
  }
  const f = out as unknown as FoundFields;
  if (f.startDate.value && f.endDate.value && f.endDate.value <= f.startDate.value) {
    f.startDate = blank();
    f.endDate = blank();
  }
  return f;
}

/* ---------- checking the AI against the document ---------- */

/** For comparing a quote with the document: case, curly quotes, dashes and line breaks don't matter. */
export function normaliseForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐‑‒–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Fields whose value is a number that the quote must show (as written, commas aside). */
const NUMBER_FIELDS: FieldKey[] = ['noticeDays', 'pricePerSeat', 'seats'];
/** Fields whose value is a date the quote must show. */
const DATE_FIELDS: FieldKey[] = ['startDate', 'endDate', 'renewalDate'];

/**
 * The model says how sure it is, and where it found each value; neither is taken on trust. A value is only
 * kept as HIGH when its quote is really in the document (on the page it names, or else anywhere) and, for
 * numbers and dates, the quote shows that value. Otherwise it is flagged "Check this" (at most the rules' 0.5), and a
 * quote that isn't in the document is dropped, so the screen never shows words the contract doesn't have.
 */
export function groundField(key: FieldKey, f: Raw, pages: string[]): Raw {
  if (f.value === null) return f;
  const quote = typeof f.quote === 'string' ? normaliseForMatch(f.quote) : '';
  const onPage = f.page !== null && Number.isInteger(f.page) ? pages[f.page - 1] : undefined;
  const found = quote.length > 0 && [onPage, ...pages].some((p) => p !== undefined && normaliseForMatch(p).includes(quote));
  const numberShown =
    !NUMBER_FIELDS.includes(key) ||
    (typeof f.value === 'number' && (quote.replace(/,/g, '').match(/\d+(?:\.\d+)?/g) ?? []).map(Number).includes(f.value));
  // Dates the same way: the quote must show that date (in any format the rules read). A date the model
  // worked out itself (e.g. renewal = the day after the end date) is worth a look, so it is flagged.
  const dateShown =
    !DATE_FIELDS.includes(key) ||
    (typeof f.value === 'string' && typeof f.quote === 'string' && datesOn(f.quote, 1).some((d) => d.iso === f.value));
  if (found && numberShown && dateShown) {
    // The page the model named may be wrong while the quote is right: point at the page that has it.
    const page = onPage !== undefined && normaliseForMatch(onPage).includes(quote) ? f.page : pages.findIndex((p) => normaliseForMatch(p).includes(quote)) + 1;
    return { ...f, page };
  }
  const confidence = Math.min(Number.isFinite(f.confidence) ? f.confidence : 0, RULES_CONFIDENCE);
  return found ? { ...f, confidence } : { ...f, confidence, quote: null, page: null };
}

/* ---------- the AI ---------- */

const aiField = z.object({
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
  confidence: z.coerce.number(),
  quote: z.string().nullable().optional(),
  page: z.coerce.number().int().nullable().optional(),
});
const aiAnswer = z.object(Object.fromEntries(FIELD_KEYS.map((k) => [k, aiField.nullable().optional()])) as Record<FieldKey, z.ZodOptional<z.ZodNullable<typeof aiField>>>);

const SYSTEM = [
  'You read software contracts and order forms for a company in India and pull out the commercial terms.',
  'Answer with ONE JSON object and nothing else. Keys: vendor, app, startDate, endDate, renewalDate, noticeDays,',
  'pricePerSeat, currency, seats, autoRenew. Each key maps to {"value", "confidence", "quote", "page"}:',
  '- value: vendor = the company selling; app = the product name as people know it, with its brand (e.g. "Microsoft 365", not the plan or edition such as "Business Premium, annual"); dates as "YYYY-MM-DD";',
  '  noticeDays = whole days of notice needed to cancel or change; pricePerSeat = price of one seat for one year as a number',
  '  (no symbols or commas); currency = ISO code such as "INR"; seats = number of seats or users; autoRenew = true or false.',
  '  Use null when the document does not say.',
  '- confidence: 0 to 1, how sure you are the value is right and stated in the document.',
  '- quote: the exact words (at most 160 characters) the value comes from; page: the [page N] it is on.',
  'Never guess a value that is not in the document. Text between [page N] markers is page N.',
].join('\n');

/** The pages with [page N] markers, cut to about 24,000 characters (the first and last pages are kept). */
export function promptText(pages: string[], max = 24_000): string {
  const marked = pages.map((t, i) => `[page ${i + 1}]\n${t.trim()}`);
  const all = marked.join('\n\n');
  if (all.length <= max) return all;
  const head: string[] = [];
  const tail: string[] = [];
  let used = 0;
  for (let i = 0, j = marked.length - 1; i <= j; ) {
    const take = (s: string) => (used + s.length <= max ? ((used += s.length), true) : false);
    if (!take(marked[i])) break;
    head.push(marked[i++]);
    if (i <= j && take(marked[j])) tail.unshift(marked[j--]);
    else break;
  }
  return [...head, '[…]', ...tail].join('\n\n').slice(0, max + 10);
}

/** The terms of a contract: the AI when a key is set (checked with zod), else the rules. Never throws. */
export async function extractTerms(
  pages: string[],
  config?: AiConfig,
  opts: { useAi?: boolean } = {},
): Promise<{ fields: FoundFields; source: AiSource }> {
  const rules = rulesExtract(pages);
  // AI_CONTRACTS=off: the contract's text never leaves the server.
  if (!(opts.useAi ?? env.AI_CONTRACTS === 'on')) {
    return { fields: finishFields(rules, {}, pages.length), source: 'rules' };
  }
  const result = await generateJson<RawFields>(
    {
      prompt: { system: SYSTEM, user: promptText(pages), maxTokens: 1200 },
      parse: (data) => {
        const parsed = aiAnswer.safeParse(data);
        if (!parsed.success) return null;
        const out: RawFields = {};
        for (const key of FIELD_KEYS) {
          const f = parsed.data[key];
          if (f) out[key] = groundField(key, { value: f.value, confidence: f.confidence, quote: f.quote ?? null, page: f.page ?? null }, pages);
        }
        return out;
      },
      fallback: () => rules,
    },
    config,
  );
  return { fields: finishFields(result.data, result.source === 'rules' ? {} : rules, pages.length), source: result.source };
}
