import { api } from './api';

/*
 * Help & support API (signed-in users; no company needed).
 *   GET  /api/help/articles?q=&type=&limit=&cursor=  -> { items, nextCursor }
 *   GET  /api/help/articles/:slug                    -> one article with its markdown body
 *   POST /api/support/tickets (multipart)            -> the saved ticket, e.g. SW-10423
 */

export type HelpArticleType = 'guide' | 'faq' | 'glossary';

/** One row of the article list. The full markdown body comes from fetchHelpArticle(slug). */
export interface HelpArticleSummary {
  slug: string;
  type: HelpArticleType;
  title: string;
  minutes: number;
  order: number;
  /** Plain text around the first match (or the start), about 160 characters. */
  excerpt: string;
}

export interface HelpArticle {
  slug: string;
  type: HelpArticleType;
  title: string;
  minutes: number;
  order: number;
  /** Markdown, as written. */
  body: string;
}

export interface HelpArticleList {
  items: HelpArticleSummary[];
  nextCursor: string | null;
}

/** The list split the way the Help screen shows it. Each part keeps the server's order. */
export interface HelpLibrary {
  guides: HelpArticleSummary[];
  faqs: HelpArticleSummary[];
  glossary: HelpArticleSummary[];
}

/** The server's page size cap. */
const MAX_LIMIT = 100;
/** Stop following cursors after this many pages, so a misbehaving server can't loop us. */
const MAX_PAGES = 10;

/**
 * Every article matching `q` (all of them when empty), grouped into guides, FAQs and glossary.
 * Follows nextCursor so nothing is cut off when the library grows past one page.
 */
export async function fetchHelpLibrary(q: string): Promise<HelpLibrary> {
  const trimmed = q.trim();
  const items: HelpArticleSummary[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    const params = new URLSearchParams({ limit: String(MAX_LIMIT) });
    if (trimmed) params.set('q', trimmed);
    if (cursor) params.set('cursor', cursor);
    const res: HelpArticleList = await api<HelpArticleList>(`/help/articles?${params.toString()}`);
    items.push(...res.items);
    cursor = res.nextCursor;
    if (!cursor) break;
  }

  return {
    guides: items.filter((a) => a.type === 'guide'),
    faqs: items.filter((a) => a.type === 'faq'),
    glossary: items.filter((a) => a.type === 'glossary'),
  };
}

/** One article with its full markdown body. */
export function fetchHelpArticle(slug: string): Promise<HelpArticle> {
  return api<HelpArticle>(`/help/articles/${encodeURIComponent(slug)}`);
}

/** Shared query keys, so the list, the guide window and the FAQ answers reuse each other's cache. */
export const helpKeys = {
  library: (q: string) => ['help', 'library', q.trim().toLowerCase()] as const,
  article: (slug: string) => ['help', 'article', slug] as const,
};

// ---------------------------------------------------------------- support tickets

/** Same values as the backend's SUPPORT_TOPICS enum, with the words shown on screen. */
export const SUPPORT_TOPICS = [
  { value: 'BUG', label: "Something isn't working" },
  { value: 'DATA_SYNC', label: 'Data or sync issue' },
  { value: 'SAVINGS', label: 'Savings ideas' },
  { value: 'BILLING', label: 'Billing or plan' },
  { value: 'ACCOUNT_ACCESS', label: 'Signing in, roles & access' },
  { value: 'OTHER', label: 'Other' },
] as const;

export type SupportTopic = (typeof SUPPORT_TOPICS)[number]['value'];

export const SUPPORT_TOPIC_VALUES = SUPPORT_TOPICS.map((t) => t.value) as [
  SupportTopic,
  ...SupportTopic[],
];

/** Screenshot rules, the same as the backend's. */
export const SCREENSHOT_MAX_BYTES = 5 * 1024 * 1024;
export const SCREENSHOT_TYPES = ['image/png', 'image/jpeg'] as const;

/** What the backend accepts in the `browser` field. Known keys only, each string at most 200 characters. */
export interface BrowserInfo {
  viewport?: string;
  screen?: string;
  timezone?: string;
  language?: string;
  platform?: string;
  path?: string;
  appVersion?: string;
  devicePixelRatio?: number;
}

export interface CreateSupportTicketInput {
  topic: SupportTopic;
  message: string;
  screenshot?: File | null;
  browser?: BrowserInfo;
}

export interface SupportTicket {
  id: string;
  /** e.g. "SW-10423" */
  ticketNumber: string;
  topic: SupportTopic;
  status: 'OPEN' | 'CLOSED';
  hasScreenshot: boolean;
  createdAt: string;
}

const clip = (s: string | undefined) => (s ? s.slice(0, 200) : undefined);

/** Browser details for the support team. Never anything personal beyond what the browser reports. */
export function collectBrowserInfo(path: string): BrowserInfo {
  if (typeof window === 'undefined') return { path: clip(path) };
  let timezone: string | undefined;
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timezone = undefined;
  }
  const dpr = window.devicePixelRatio;
  return {
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    screen: window.screen ? `${window.screen.width}x${window.screen.height}` : undefined,
    timezone: clip(timezone),
    language: clip(navigator.language),
    platform: clip(navigator.platform || undefined),
    path: clip(path),
    devicePixelRatio: Number.isFinite(dpr) && dpr > 0 && dpr <= 10 ? dpr : undefined,
  };
}

/**
 * Sends the ticket as multipart/form-data. The company is not in the body: the API reads it
 * from X-Merchant-Id (added by api()) and checks the user belongs to it.
 */
export function createSupportTicket(input: CreateSupportTicketInput): Promise<SupportTicket> {
  const formData = new FormData();
  formData.append('topic', input.topic);
  formData.append('message', input.message);
  if (input.browser) {
    // Drop empty keys so the JSON stays within the backend's 1 KB limit
    const browser = Object.fromEntries(
      Object.entries(input.browser).filter(([, v]) => v !== undefined && v !== ''),
    );
    formData.append('browser', JSON.stringify(browser));
  }
  if (input.screenshot) formData.append('screenshot', input.screenshot);

  return api<SupportTicket>('/support/tickets', { method: 'POST', body: formData });
}
