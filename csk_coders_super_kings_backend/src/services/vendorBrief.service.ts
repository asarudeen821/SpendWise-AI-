import { generateText, type AiConfig, type AiSource } from '../lib/ai';
import type { TenantDb } from '../lib/tenant';
import { formatDay, getVendorDetail, todayIso, type VendorDetail } from './vendors.service';

/**
 * "Before you talk to them": a two-sentence tip shown on a vendor.
 * The server works out every number; the model only phrases them. An answer that mentions a
 * number not in the facts is thrown away. Only the vendor's name and numbers are sent: no
 * company name, no people, no email addresses.
 */

export const BRIEF_TTL_MS = 24 * 3600 * 1000;

export interface VendorBrief {
  text: string;
  source: AiSource;
  generatedAt: string;
}

export interface BriefFacts {
  vendor: string;
  yearlySpend: string;
  changeVsLastYear: string | null;
  activeSubscriptions: number;
  nextRenewal: string | null;
  daysToRenewal: number | null;
  biggestSubscription: { name: string; seatsPurchased: number; seatsUnassigned: number } | null;
  seatsUnassignedTotal: number;
  openSavingsIdeas: number;
  openSavingsTotal: string;
}

const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(Math.round(n * 100))}%`;

export function briefFacts(d: VendorDetail, today = todayIso()): BriefFacts {
  const live = d.apps.filter((a) => a.status !== 'RETIRED');
  const biggest = live[0];
  const renewal = d.kpis.nextRenewal;
  return {
    vendor: d.name,
    yearlySpend: d.kpis.yearlySpend.formatted,
    changeVsLastYear: d.kpis.changeVsLastYear === null ? null : pct(d.kpis.changeVsLastYear),
    activeSubscriptions: live.length,
    nextRenewal: renewal ? formatDay(renewal) : null,
    daysToRenewal: renewal
      ? Math.round((Date.parse(`${renewal}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
      : null,
    biggestSubscription: biggest
      ? {
          name: biggest.name,
          seatsPurchased: biggest.seatsPurchased,
          seatsUnassigned: Math.max(0, biggest.seatsPurchased - biggest.seatsUsed),
        }
      : null,
    seatsUnassignedTotal: live.reduce((s, a) => s + Math.max(0, a.seatsPurchased - a.seatsUsed), 0),
    openSavingsIdeas: d.openRecommendations.length,
    openSavingsTotal: d.openSavingsTotal.formatted,
  };
}

/** The fixed text used when no model answers. Picks the single most useful point. */
export function ruleBrief(f: BriefFacts): string {
  const when = f.nextRenewal ? `the ${f.nextRenewal} renewal` : 'your next renewal';
  if (f.activeSubscriptions === 0) {
    return 'You have no active subscriptions with this vendor. Check whether you still need any open contract.';
  }
  const big = f.biggestSubscription;
  if (big && big.seatsUnassigned >= 5 && big.seatsUnassigned / Math.max(1, big.seatsPurchased) >= 0.01) {
    return `${big.seatsUnassigned.toLocaleString('en-IN')} of ${big.seatsPurchased.toLocaleString('en-IN')} ${big.name} seats are not assigned to anyone. Ask for a true-down before ${when}.`;
  }
  if (f.openSavingsIdeas > 0) {
    const ideas = f.openSavingsIdeas === 1 ? '1 open savings idea' : `${f.openSavingsIdeas} open savings ideas`;
    return `You have ${ideas} worth ${f.openSavingsTotal} a year with this vendor. Raise them before ${when}.`;
  }
  const c = f.changeVsLastYear;
  if (c && c.startsWith('+') && parseInt(c.slice(1), 10) >= 5) {
    return `Spend is up ${c.slice(1)} on last year. Ask what the increase pays for before ${when}.`;
  }
  if (c && c.startsWith('−') && parseInt(c.slice(1), 10) >= 5) {
    return `Spend is down ${c.slice(1)} on last year. Make sure the quote for ${when} reflects the lower use.`;
  }
  return `Spend is steady at ${f.yearlySpend} a year. Ask for a multi-year discount before ${when}.`;
}

const numbersIn = (s: string) => new Set((s.replace(/,/g, '').match(/\d+(?:\.\d+)?/g) ?? []).map(Number));

/** Every number the model wrote must come from the facts (₹ amounts, seats, dates, percentages). */
export function onlyKnownNumbers(text: string, f: BriefFacts): boolean {
  const known = numbersIn(JSON.stringify(f));
  return [...numbersIn(text)].every((n) => known.has(n));
}

/**
 * The facts in plain words. Field names alone misled the model (it once asked the vendor "for an open
 * savings opportunity of ₹3.1 L": that figure is SpendWise's own savings ideas, not an offer). Every number
 * here is one of the facts, written as onlyKnownNumbers expects.
 */
export function factLines(f: BriefFacts): string {
  const big = f.biggestSubscription;
  return [
    `Facts about ${f.vendor}, the vendor (our own figures, not anything the vendor has offered):`,
    `- What we spend with them a year: ${f.yearlySpend}`,
    f.changeVsLastYear ? `- Change in that spend on last year: ${f.changeVsLastYear}` : null,
    `- Our active subscriptions with them: ${f.activeSubscriptions}`,
    f.nextRenewal ? `- Our next renewal with them: ${f.nextRenewal}${f.daysToRenewal !== null ? `, in ${f.daysToRenewal} days` : ''}` : '- Our next renewal with them: not known',
    big ? `- Our biggest subscription: ${big.name}, ${big.seatsPurchased} seats bought, ${big.seatsUnassigned} of them not assigned to anyone` : null,
    `- Seats we pay for that nobody is assigned, all their subscriptions together: ${f.seatsUnassignedTotal}`,
    f.openSavingsIdeas > 0
      ? `- Savings ideas our own tool found for this vendor and we have not acted on yet: ${f.openSavingsIdeas}, worth ${f.openSavingsTotal} a year to us`
      : '- Savings ideas our own tool found for this vendor: none open',
  ]
    .filter((l): l is string => l !== null)
    .join('\n');
}

export function briefPrompt(f: BriefFacts) {
  return {
    system: [
      'You help a software buyer at an Indian company prepare for a call with a vendor.',
      'Write exactly two short sentences: the single most useful fact, then one thing to ask the vendor for.',
      'Ask only for what a buyer can ask a vendor for: fewer seats (a true-down), a lower price, a discount for a longer term, or better renewal terms.',
      'Keep every number with what it measures, and never join two facts into one claim: our total yearly spend is not the cost of the unassigned seats.',
      'Use only the facts given. Never invent numbers, names, dates or discounts.',
      'Copy money exactly as written in the facts (₹ with L or Cr). Plain English, no markdown, no greeting, under 40 words.',
    ].join(' '),
    user: factLines(f),
    maxTokens: 160,
  };
}

/* ---------- cache: one brief per company and vendor, for 24 hours ---------- */

const cache = new Map<string, { brief: VendorBrief; expires: number }>();
/** Over this many entries, expired ones are swept out when a brief is saved. */
const SWEEP_OVER = 500;

function remember(k: string, brief: VendorBrief) {
  const now = Date.now();
  if (cache.size >= SWEEP_OVER) {
    for (const [key, v] of cache) if (v.expires <= now) cache.delete(key);
  }
  cache.set(k, { brief, expires: now + BRIEF_TTL_MS });
}

/** Tests only. */
export const briefCacheSize = () => cache.size;
const key = (merchantId: string, vendorId: string) => `${merchantId}:${vendorId}`;

export function forgetBrief(merchantId: string, vendorId: string) {
  cache.delete(key(merchantId, vendorId));
}

/** Tests only. */
export function clearBriefCache() {
  cache.clear();
}

export async function getVendorBrief(
  db: TenantDb,
  vendorId: string,
  opts: { refresh?: boolean; config?: AiConfig } = {},
): Promise<VendorBrief> {
  const k = key(db.merchantId, vendorId);
  const detail = await getVendorDetail(db, vendorId); // 404s for another company's vendor before any cache read
  const hit = cache.get(k);
  if (hit && hit.expires <= Date.now()) cache.delete(k);
  else if (!opts.refresh && hit) return hit.brief;

  const facts = briefFacts(detail);
  const { text, source } = await generateText(
    {
      prompt: briefPrompt(facts),
      fallback: () => ruleBrief(facts),
      accept: (t) => onlyKnownNumbers(t, facts),
      maxChars: 280,
    },
    opts.config,
  );
  const brief = { text, source, generatedAt: new Date().toISOString() };
  remember(k, brief);
  return brief;
}

