import type { HelpArticle, HelpArticleSummary, HelpArticleType } from '@/api/help';

/*
 * The backend's help articles (api/content/help/*.md), copied so the mock answers
 * GET /api/help/articles exactly like the real API: same slugs, order, search and excerpts.
 * Keep in step with the backend when articles change.
 */
export const mockHelpArticles: HelpArticle[] = [
  {
    slug: 'getting-started',
    type: 'guide',
    title: 'Getting started with SpendWise',
    minutes: 4,
    order: 1,
    body: `SpendWise shows every SaaS app your company pays for, who uses it and where money can be saved.

1. Pick your company from the company chooser. If you work for more than one company, you can switch at any time from the top bar.
2. Open **Overview** to see total annual spend, the number of apps and vendors, and how many purchased seats are actually used.
3. Open **Apps** to see each subscription with its cost, seats and renewal date.
4. Open **Savings** to review the opportunities SpendWise has found, such as unused seats or duplicate apps.

What you can change depends on your role. Owners and admins manage everything; finance approves savings; procurement carries them out; app owners look after their own apps; viewers can read everything but change nothing.`,
  },
  {
    slug: 'connecting-data',
    type: 'guide',
    title: 'Connecting your data sources',
    minutes: 5,
    order: 2,
    body: `SpendWise builds its picture of your apps from connectors: your identity provider (to know who has a seat), your finance system (to know what you pay) and the apps themselves (to know who is active).

Connector tokens are encrypted before they are stored, and SpendWise only ever reads from them.

After you connect a source, the first sync can take up to an hour for a large company. Seat counts and last-active dates update on every sync after that.`,
  },
  {
    slug: 'reading-savings',
    type: 'guide',
    title: 'Reading the savings page',
    minutes: 3,
    order: 3,
    body: `Each saving is an estimate of what your company could stop paying in a year. There are four kinds:

- **Unused seats**: licences nobody has used recently.
- **Duplicate app**: two apps that do the same job.
- **Renewal negotiation**: a contract coming up for renewal where a better price is likely. Act before its notice date, or the contract renews on the old terms.
- **Downgrade plan**: a cheaper plan would cover how the app is actually used.

"Savings found" adds up everything that has not been rejected.`,
  },
  {
    slug: 'approving-a-saving',
    type: 'guide',
    title: 'Approving and implementing a saving',
    minutes: 3,
    order: 4,
    body: `A saving moves through three steps:

1. **Open**: found by SpendWise and waiting for a decision.
2. **Approved** or **Rejected**: finance, an admin or the owner decides. Rejecting needs a short reason, which the app owner can read.
3. **Implemented**: procurement, an admin or the owner marks it done once the seats are cancelled or the contract is changed.

Everyone affected is notified, and every decision is recorded in the audit log.`,
  },
  {
    slug: 'faq-seat-counts',
    type: 'faq',
    title: 'Why do the seat counts differ from my invoice?',
    minutes: 2,
    order: 1,
    body: `Your invoice shows the seats you bought. SpendWise also shows the seats that are used, meaning assigned to someone who has been active recently. The gap between the two is where unused-seat savings come from.

Counts can also lag by up to one sync after a change in your identity provider.`,
  },
  {
    slug: 'faq-who-can-approve',
    type: 'faq',
    title: 'Who can approve a saving?',
    minutes: 1,
    order: 2,
    body: 'Owners, admins and finance can approve or reject a saving. Procurement, admins and owners can mark an approved saving as implemented. App owners and viewers can see savings but cannot decide on them.',
  },
  {
    slug: 'glossary-notice-date',
    type: 'glossary',
    title: 'Notice date',
    minutes: 1,
    order: 1,
    body: 'The notice date is the last day you can cancel or renegotiate a contract before it renews automatically. It is usually 30 to 90 days before the renewal date. Miss it and the contract renews on its current terms, so SpendWise flags renewals well ahead of their notice date.',
  },
  {
    slug: 'glossary-utilisation',
    type: 'glossary',
    title: 'Utilisation',
    minutes: 1,
    order: 2,
    body: 'Utilisation is the share of purchased seats that are in use. 82% utilisation on 4,180 seats means about 750 seats are paid for but unused.',
  },
  {
    slug: 'glossary-renewal',
    type: 'glossary',
    title: 'Renewal date',
    minutes: 1,
    order: 3,
    body: 'The renewal date is when a subscription or contract starts its next term and the next bill is due. Changes usually have to be agreed before the notice date, not the renewal date itself.',
  },
];

// ---------------------------------------------------------------- search (same rules as the API)

const STOP_WORDS = new Set(
  'a an and are can do does for how i in is it my of on or the to what when why with'.split(' '),
);
const TYPE_RANK: Record<HelpArticleType, number> = { guide: 0, faq: 1, glossary: 2 };

const normalise = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const toPlain = (md: string) =>
  md
    .replace(/`{1,3}/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s?)/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** A term at a word start: "date" matches "dates", not "update". */
const hasWord = (text: string, term: string) => new RegExp(`(^| )${term}`).test(text);

function queryTerms(q: string): string[] {
  const all = normalise(q).split(' ').filter(Boolean);
  const terms = all.filter((t) => !STOP_WORDS.has(t));
  return [...new Set(terms.length ? terms : all)];
}

const byTypeThenOrder = (a: HelpArticle, b: HelpArticle) =>
  TYPE_RANK[a.type] - TYPE_RANK[b.type] || a.order - b.order || a.title.localeCompare(b.title);

function excerpt(a: HelpArticle, terms: string[], size = 160): string {
  const plain = toPlain(a.body);
  const lower = plain.toLowerCase();
  let at = -1;
  for (const c of [terms.join(' '), ...terms].filter(Boolean)) {
    at = lower.indexOf(c);
    if (at >= 0) break;
  }
  if (plain.length <= size) return plain;
  if (at < 0) return `${plain.slice(0, size).replace(/\s+\S*$/, '')}…`;
  let start = Math.max(0, at - Math.floor(size / 3));
  let end = Math.min(plain.length, start + size);
  start = Math.max(0, end - size);
  if (start > 0) start = plain.indexOf(' ', start) + 1 || start;
  if (end < plain.length)
    end = plain.lastIndexOf(' ', end) > at ? plain.lastIndexOf(' ', end) : end;
  return `${start > 0 ? '…' : ''}${plain.slice(start, end).trim()}${end < plain.length ? '…' : ''}`;
}

/** Every term must appear in the title or body; best matches first, then guides, FAQs, glossary. */
export function searchMockHelp(q: string, type?: HelpArticleType | null): HelpArticleSummary[] {
  const terms = queryTerms(q);
  const pool = mockHelpArticles.filter((a) => !type || a.type === type);
  let ranked: HelpArticle[];

  if (!terms.length) {
    ranked = [...pool].sort(byTypeThenOrder);
  } else {
    const phrase = terms.join(' ');
    ranked = pool
      .map((a) => ({ a, title: normalise(a.title), body: normalise(toPlain(a.body)) }))
      .filter(({ title, body }) => terms.every((t) => hasWord(title, t) || hasWord(body, t)))
      .map(({ a, title, body }) => {
        let score = 0;
        if (terms.length > 1 && hasWord(title, phrase)) score += 10;
        if (terms.length > 1 && hasWord(body, phrase)) score += 5;
        for (const t of terms) {
          if (hasWord(title, t)) score += 3;
          if (hasWord(body, t)) score += 1;
        }
        return { a, score };
      })
      .sort((x, y) => y.score - x.score || byTypeThenOrder(x.a, y.a))
      .map(({ a }) => a);
  }

  return ranked.map((a) => ({
    slug: a.slug,
    type: a.type,
    title: a.title,
    minutes: a.minutes,
    order: a.order,
    excerpt: excerpt(a, terms),
  }));
}
