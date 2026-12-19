import type { CompanyMembership } from '@/api/me';
import { env } from '@/lib/env';
import { formatDate } from '@/lib/formatDate';
import { formatINR } from '@/lib/formatINR';
import { ROLE_LABEL } from '@/lib/roles';

// Pure rules for the company picker, kept out of the components so they are easy to test.

const time = (iso: string | null) => (iso ? Date.parse(iso) || 0 : 0);

/** Active first, then most recently opened, then by name. Paused companies go last. */
export function sortMemberships(list: CompanyMembership[]): CompanyMembership[] {
  return [...list].sort(
    (a, b) =>
      Number(a.status !== 'ACTIVE') - Number(b.status !== 'ACTIVE') ||
      time(b.lastOpenedAt) - time(a.lastOpenedAt) ||
      a.name.localeCompare(b.name),
  );
}

/** The one active company that gets the "Last opened" chip, if any was ever opened. */
export function lastOpenedId(list: CompanyMembership[]): string | null {
  let best: CompanyMembership | null = null;
  for (const m of list) {
    if (m.status !== 'ACTIVE' || !m.lastOpenedAt) continue;
    if (!best || time(m.lastOpenedAt) > time(best.lastOpenedAt)) best = m;
  }
  return best?.companyId ?? null;
}

/** Name or slug, ignoring case and surrounding spaces. */
export function filterMemberships(list: CompanyMembership[], query: string): CompanyMembership[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  return list.filter((m) => m.name.toLowerCase().includes(q) || m.slug.toLowerCase().includes(q));
}

export const activeCount = (list: CompanyMembership[]) =>
  list.filter((m) => m.status === 'ACTIVE').length;

/** "You're a member of 2 companies. Which one do you want to open?" (active companies only) */
export function memberOfText(count: number): string {
  if (count === 0) return 'None of your companies can be opened right now.';
  return `You're a member of ${count} ${count === 1 ? 'company' : 'companies'}. Which one do you want to open?`;
}

export const PAUSED_TEXT = 'Paused by SpendWise. Contact your admin.';

export function statusLine(m: CompanyMembership): string {
  if (m.pendingForYou > 0) {
    return `${m.pendingForYou} ${m.pendingForYou === 1 ? 'approval' : 'approvals'} waiting on you`;
  }
  return 'No actions waiting';
}

export const appsText = (count: number) => `${count} ${count === 1 ? 'app' : 'apps'}`;

export const savingsText = (amount: number) => `${formatINR(amount)} savings found`;

export const companyUrl = (slug: string) => `${env.appDomain}/m/${slug}`;

export const lastOpenedText = (iso: string | null) =>
  iso ? `Last opened ${formatDate(iso)}` : null;

/** Everything on the card in one sentence, for screen readers. */
export function cardLabel(m: CompanyMembership): string {
  const parts = [
    m.status === 'ACTIVE' ? `Open ${m.name}` : m.name,
    `Your role: ${ROLE_LABEL[m.role]}`,
    m.appCount !== undefined ? appsText(m.appCount) : null,
    m.savingsFoundInr ? savingsText(m.savingsFoundInr) : null,
    m.status === 'ACTIVE' ? statusLine(m) : PAUSED_TEXT,
    lastOpenedText(m.lastOpenedAt),
  ];
  return `${parts.filter(Boolean).join('. ')}.`;
}

/** Fixed palette so a company keeps its colour between visits. Acme → indigo, Nova → teal. */
const TILE_COLOURS = [
  '#7C3AED',
  '#B45309',
  '#BE185D',
  '#0F766E',
  '#0369A1',
  '#4338CA',
  '#15803D',
  '#C2410C',
];

export function tileColour(slug: string): string {
  let hash = 7;
  for (const char of slug) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  return TILE_COLOURS[hash % TILE_COLOURS.length]!;
}
