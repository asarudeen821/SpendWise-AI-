import { aiConfigFromEnv, aiConfigured, generateText, type AiConfig } from '../lib/ai';
import { logger } from '../lib/logger';
import { formatInr } from '../lib/money';
import type { TenantDb } from '../lib/tenant';
import { App, AppSeat, Employee, Recommendation } from '../models';
import type { Confidence, RecommendationAction } from '../models/Recommendation';

/**
 * The rule engine. Each rule looks at the company's apps and seats and may produce an idea. An idea has a
 * fingerprint (rule + app), so running the engine again updates it instead of making a second one.
 *
 * Rules 1 to 7 are built. Rules 8 to 12 are not defined yet.
 *  1 Seats nobody has            > reduce quantity
 *  2 Seats rarely used           > reassign
 *  3 Seats held by leavers       > cancel (take the seats back)
 *  4 App almost nobody opens     > cancel
 *  5 Two tools doing one job     > consolidate
 *  6 Plan costs more than needed > downgrade
 *  7 Big renewal coming          > review renewal
 */
export const RULES_BUILT = [1, 2, 3, 4, 5, 6, 7] as const;

const RARELY_USED_DAYS = 30;
const MIN_SEATS = 5;
const DEAD_APP_SHARE = 0.3;
const LOW_USE_SHARE = 0.6;
const RENEWAL_WITHIN_DAYS = 45;
const RENEWAL_MIN_SPEND = 500_000;
const RENEWAL_PUSH_BACK = 0.05;
const DOWNGRADE_SHARE = 0.25;
/** A dismissed idea comes back when what the rule counted moves by more than this. */
export const REOPEN_CHANGE = 0.2;
const REASON_TIMEOUT_MS = 3000;
/** At most this many AI reason calls run at once (free tiers allow only a few calls a minute). */
export const REASON_CONCURRENCY = 4;
/** Per run: new ideas, then open ideas still showing their template sentence. */
const MAX_NEW_REWRITES = 40;
const MAX_OLD_REWRITES = 20;
/** All the reason calls of one run share this budget. */
export const REASONS_BUDGET_MS = 8000;

export interface Candidate {
  rule: number;
  action: RecommendationAction;
  fingerprint: string;
  appId: string | null;
  appLabel: string;
  ownerUserId: string | null;
  title: string;
  /** The plain sentence used when the AI rewrite is off, slow or fails. */
  template: string;
  evidence: string[];
  confidence: Confidence;
  saving: number;
  /** What the rule counted (unused seats, leavers, ...). */
  basis: number;
}

const n = (x: number) => x.toLocaleString('en-IN');
const plural = (count: number, one: string, many = `${one}s`) => `${n(count)} ${count === 1 ? one : many}`;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? 0 : s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};

/** Every idea the rules see right now. Reads only; nothing is saved here. */
export async function findCandidates(db: TenantDb, now = new Date()): Promise<Candidate[]> {
  const cutoffMs = now.getTime() - RARELY_USED_DAYS * 86_400_000;
  const [apps, allSeats, employees] = await Promise.all([
    db.find(App, { status: { $ne: 'RETIRED' } }),
    db.find(AppSeat, {}),
    Employee.find(db.scope({})).select('status'),
  ]);
  const empStatus = new Map(employees.map((e) => [e.id, e.status]));
  const seatInfo = new Map<string, { leavers: number; rarely: number }>();
  for (const s of allSeats) {
    const status = empStatus.get(s.employeeId);
    if (!status) continue;
    const cur = seatInfo.get(s.appId) ?? { leavers: 0, rarely: 0 };
    if (status === 'INACTIVE') cur.leavers++;
    else if (status === 'ACTIVE' && (!s.lastActiveAt || s.lastActiveAt.getTime() < cutoffMs)) cur.rarely++;
    seatInfo.set(s.appId, cur);
  }

  const perSeat = (a: App) => (a.seatsPurchased > 0 ? a.annualCost / a.seatsPurchased : 0);
  const medianPerSeat = median(apps.filter((a) => a.seatsPurchased > 0).map(perSeat));
  const out: Candidate[] = [];

  const base = (a: App, rule: number, action: RecommendationAction) => ({
    rule,
    action,
    fingerprint: `r${rule}:${a.id}`,
    appId: a.id,
    appLabel: a.name,
    ownerUserId: a.ownerUserId ?? null,
  });

  const dead = new Set<string>();
  for (const a of apps) {
    const share = a.seatsPurchased > 0 ? a.seatsUsed / a.seatsPurchased : 1;
    const shareText = `${Math.round(share * 100)}%`;

    // 4: almost nobody opens it
    if (a.seatsPurchased >= 10 && share < DEAD_APP_SHARE && a.annualCost > 0) {
      dead.add(a.id);
      out.push({
        ...base(a, 4, 'CANCEL'),
        title: `Stop ${a.name} and move the few people who use it`,
        template: `Only ${shareText} of ${a.name} seats are used, so it is mostly money for nothing.`,
        evidence: [
          `${n(a.seatsUsed)} of ${n(a.seatsPurchased)} seats are in use (${shareText}).`,
          `${a.name} costs ${formatInr(a.annualCost)} a year.`,
        ],
        confidence: share < 0.15 ? 'HIGH' : 'MEDIUM',
        saving: Math.round(a.annualCost),
        basis: a.seatsUsed,
      });
    }

    // 1: seats nobody has
    const unused = a.seatsPurchased - a.seatsUsed;
    if (!dead.has(a.id) && unused >= MIN_SEATS && unused / Math.max(a.seatsPurchased, 1) >= 0.1) {
      out.push({
        ...base(a, 1, 'REDUCE_QUANTITY'),
        title: `Stop paying for ${plural(unused, 'seat')} nobody has on ${a.name}`,
        template: `You pay for ${n(a.seatsPurchased)} seats on ${a.name} but only ${n(a.seatsUsed)} are given to anyone.`,
        evidence: [
          `${n(a.seatsPurchased)} seats are paid for.`,
          `Only ${n(a.seatsUsed)} are assigned to a person.`,
          `One seat costs about ${formatInr(perSeat(a))} a year.`,
        ],
        confidence: 'HIGH',
        saving: Math.round(unused * perSeat(a)),
        basis: unused,
      });
    }

    const info = seatInfo.get(a.id);
    // 3: seats held by people who left
    if (info && info.leavers > 0) {
      out.push({
        ...base(a, 3, 'CANCEL'),
        title: `Remove ${plural(info.leavers, 'seat')} on ${a.name} held by people who left`,
        template: `HR lists ${plural(info.leavers, 'person', 'people')} on ${a.name} as having left, but their seats are still assigned.`,
        evidence: [
          `${plural(info.leavers, 'person', 'people')} who left still hold a seat.`,
          `One seat costs about ${formatInr(perSeat(a))} a year.`,
        ],
        confidence: 'HIGH',
        saving: Math.round(info.leavers * perSeat(a)),
        basis: info.leavers,
      });
    }
    // 2: seats rarely used
    if (info && info.rarely >= 3) {
      out.push({
        ...base(a, 2, 'REASSIGN'),
        title: `Reassign ${plural(info.rarely, 'seat')} on ${a.name} that are rarely used`,
        template: `${plural(info.rarely, 'person', 'people')} have not opened ${a.name} in ${RARELY_USED_DAYS} days. Their seats could go to people who ask for one.`,
        evidence: [
          `${plural(info.rarely, 'person', 'people')} have not opened it in ${RARELY_USED_DAYS} days.`,
          `One seat costs about ${formatInr(perSeat(a))} a year.`,
        ],
        confidence: 'MEDIUM',
        saving: Math.round(info.rarely * perSeat(a)),
        basis: info.rarely,
      });
    }

    // 6: the plan costs more than it needs to
    if (!dead.has(a.id) && share >= DEAD_APP_SHARE && share < LOW_USE_SHARE && perSeat(a) >= medianPerSeat && a.annualCost > 0) {
      out.push({
        ...base(a, 6, 'DOWNGRADE'),
        title: `Move ${a.name} to a cheaper plan`,
        template: `Only ${shareText} of ${a.name} seats are used and each seat costs more than most of your other apps.`,
        evidence: [
          `${shareText} of seats are in use.`,
          `A seat costs ${formatInr(perSeat(a))} a year, above your usual ${formatInr(medianPerSeat)}.`,
        ],
        confidence: 'MEDIUM',
        saving: Math.round(a.annualCost * DOWNGRADE_SHARE),
        basis: Math.round(share * 100),
      });
    }

    // 7: a big renewal is close
    if (a.renewalDate && a.annualCost >= RENEWAL_MIN_SPEND) {
      const days = Math.round((Date.parse(`${a.renewalDate}T00:00:00Z`) - now.getTime()) / 86_400_000);
      if (days >= 0 && days <= RENEWAL_WITHIN_DAYS) {
        out.push({
          ...base(a, 7, 'REVIEW_RENEWAL'),
          title: `Push back on the ${a.name} renewal price`,
          template: `${a.name} renews in ${plural(days, 'day')} and costs ${formatInr(a.annualCost)} a year. Ask for a better price before it renews.`,
          evidence: [
            `It renews on ${a.renewalDate}, in ${plural(days, 'day')}.`,
            `It costs ${formatInr(a.annualCost)} a year.`,
          ],
          confidence: 'MEDIUM',
          saving: Math.round(a.annualCost * RENEWAL_PUSH_BACK),
          basis: Math.round(a.annualCost),
        });
      }
    }
  }

  // 5: two tools doing one job. In each category the least used one is the one to drop.
  const byCategory = new Map<string, App[]>();
  for (const a of apps) if (a.category) byCategory.set(a.category, [...(byCategory.get(a.category) ?? []), a]);
  for (const [category, list] of byCategory) {
    if (list.length < 2) continue;
    const weakest = [...list].sort((x, y) => x.seatsUsed / Math.max(x.seatsPurchased, 1) - y.seatsUsed / Math.max(y.seatsPurchased, 1))[0]!;
    const keep = list.filter((a) => a.id !== weakest.id).sort((x, y) => y.seatsUsed - x.seatsUsed)[0]!;
    if (weakest.seatsUsed / Math.max(weakest.seatsPurchased, 1) > LOW_USE_SHARE || dead.has(weakest.id) || weakest.annualCost <= 0) continue;
    out.push({
      ...base(weakest, 5, 'CONSOLIDATE'),
      title: `Move ${weakest.name} users to ${keep.name}`,
      template: `${weakest.name} and ${keep.name} are both ${category} tools. ${keep.name} is used more, so ${weakest.name} can go.`,
      evidence: [
        `Both are ${category} tools.`,
        `${n(keep.seatsUsed)} people use ${keep.name}, ${n(weakest.seatsUsed)} use ${weakest.name}.`,
        `${weakest.name} costs ${formatInr(weakest.annualCost)} a year.`,
      ],
      confidence: 'MEDIUM',
      saving: Math.round(weakest.annualCost),
      basis: weakest.seatsUsed,
    });
  }
  return out;
}

// ---------------------------------------------------------------- the one-line reason

/** The numbers in a sentence, as written ("1,200", "3.4"); a full stop or comma after one is not part of it. */
const numbersIn = (text: string) => new Set((text.match(/\d[\d,.]*/g) ?? []).map((x) => x.replace(/[.,]+$/, '')));

/**
 * True when an idea's saved reason quotes a number that today's facts no longer have
 * (e.g. "12 seats are unused" after the count became 20): the sentence must be written again.
 */
export function reasonOutdated(reason: string, c: Pick<Candidate, 'template' | 'evidence'>): boolean {
  const allowed = numbersIn([c.template, ...c.evidence].join(' '));
  return [...numbersIn(reason)].some((x) => !allowed.has(x));
}

/**
 * The reason, written by the AI when it is set up and answers within 3 seconds; otherwise the template.
 * It is thrown away if it brings in a number that is not in the facts.
 */
export async function writeReason(
  c: Candidate,
  timeoutMs = REASON_TIMEOUT_MS,
  config?: AiConfig,
  /** The whole run's deadline (writeReasons): when it fires, this call stops too. */
  outer?: AbortSignal,
): Promise<{ text: string; rateLimited: boolean }> {
  const facts = [c.template, ...c.evidence].join(' ');
  const allowed = numbersIn(facts);
  if (outer?.aborted) return { text: c.template, rateLimited: false };
  // When the timer (or the run's deadline) wins, the call in flight is cancelled, so it stops using the
  // provider's quota.
  const stop = new AbortController();
  const ask = generateText(
    {
      prompt: {
        system:
          'You write one plain-English sentence, under 25 words, explaining why a company should make this change to a software subscription. Use only the facts given. Do not add numbers.',
        user: `Change: ${c.title}\nFacts: ${facts}`,
        maxTokens: 80,
      },
      fallback: () => c.template,
      accept: (text) => [...numbersIn(text)].every((x) => allowed.has(x)),
      maxChars: 220,
      signal: stop.signal,
    },
    config,
  ).then((r) => ({ text: r.text, rateLimited: r.rateLimited }));
  let timer: NodeJS.Timeout | undefined;
  let onOuter: (() => void) | undefined;
  const late = new Promise<{ text: string; rateLimited: boolean }>((resolve) => {
    const giveUp = () => {
      stop.abort();
      resolve({ text: c.template, rateLimited: false });
    };
    timer = setTimeout(giveUp, timeoutMs);
    onOuter = giveUp;
    outer?.addEventListener('abort', giveUp, { once: true });
  });
  try {
    return await Promise.race([ask, late]);
  } catch {
    return { text: c.template, rateLimited: false };
  } finally {
    clearTimeout(timer);
    if (onOuter) outer?.removeEventListener('abort', onOuter);
  }
}

/**
 * Writes reasons for these ideas, at most REASON_CONCURRENCY at a time and within budgetMs in all.
 * Once a provider answers 429 (rate limited), or the budget is spent, no new calls start, calls in flight
 * are cancelled, and the rest keep their template for the next run to try. Returns fingerprint -> reason,
 * only for the ideas that got a reason different from their template.
 */
export async function writeReasons(
  list: Candidate[],
  opts: { timeoutMs?: number; budgetMs?: number; config?: AiConfig } = {},
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (list.length === 0 || !aiConfigured(opts.config ?? aiConfigFromEnv())) return out;
  const run = new AbortController();
  const deadline = setTimeout(() => run.abort(), opts.budgetMs ?? REASONS_BUDGET_MS);
  let next = 0;
  let limited = false;
  const lane = async () => {
    while (!limited && !run.signal.aborted && next < list.length) {
      const c = list[next++];
      const r = await writeReason(c, opts.timeoutMs, opts.config, run.signal);
      if (r.rateLimited) limited = true;
      if (r.text !== c.template) out.set(c.fingerprint, r.text);
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(REASON_CONCURRENCY, list.length) }, lane));
  } finally {
    clearTimeout(deadline);
  }
  if (limited) logger.warn({ written: out.size, asked: list.length }, 'AI rate limit reached; the other ideas keep their template');
  else if (run.signal.aborted) logger.info({ written: out.size, asked: list.length }, 'AI reason budget spent; the other ideas keep their template');
  return out;
}

// ---------------------------------------------------------------- one run

export interface RunSummary {
  created: number;
  updated: number;
  reopened: number;
  skipped: number;
}

const changedBy = (before: number | null, after: number) => (before === null || before === 0 ? after !== 0 : Math.abs(after - before) / before > REOPEN_CHANGE);

/**
 * Finds the ideas and saves them for this company:
 * new idea > created; open idea > numbers refreshed; dismissed or rejected idea > left alone until its 90 days
 * are up, or sooner if what the rule counted moved by more than 20%; ideas already with an approval are never touched.
 */
export async function runEngine(db: TenantDb, opts: { rewrite?: boolean; now?: Date } = {}): Promise<RunSummary> {
  const now = opts.now ?? new Date();
  const found = await findCandidates(db, now);
  const fps = found.map((c) => c.fingerprint);
  const existingRows = fps.length ? await db.find(Recommendation, { fingerprint: { $in: fps } }) : [];
  const existing = new Map(existingRows.map((r) => [r.fingerprint, r]));
  const out: RunSummary = { created: 0, updated: 0, reopened: 0, skipped: 0 };

  // Open ideas whose reason quotes numbers the facts no longer have get today's template (and a rewrite).
  const outdated = new Set(
    found
      .filter((c) => {
        const row = existing.get(c.fingerprint);
        return row?.status === 'OPEN' && reasonOutdated(row.reason, c);
      })
      .map((c) => c.fingerprint),
  );

  let reasons = new Map<string, string>();
  if (opts.rewrite) {
    const fresh = found.filter((c) => !existing.has(c.fingerprint)).slice(0, MAX_NEW_REWRITES);
    // Open ideas still showing the template (written while no model was set up, or just outdated) get another try.
    const stale = found
      .filter((c) => {
        const row = existing.get(c.fingerprint);
        return row?.status === 'OPEN' && (row.reason === c.template || outdated.has(c.fingerprint));
      })
      .slice(0, MAX_OLD_REWRITES);
    reasons = await writeReasons([...fresh, ...stale]);
  }

  for (const c of found) {
    const row = existing.get(c.fingerprint);
    const numbers = { title: c.title, evidence: c.evidence, confidence: c.confidence, yearlySaving: c.saving, basis: c.basis, ownerUserId: c.ownerUserId, appId: c.appId, appLabel: c.appLabel };
    if (!row) {
      await db.create(Recommendation, { ...numbers, rule: c.rule, action: c.action, fingerprint: c.fingerprint, reason: reasons.get(c.fingerprint) ?? c.template });
      out.created++;
    } else if (row.status === 'OPEN') {
      const reason = reasons.get(c.fingerprint) ?? (outdated.has(c.fingerprint) ? c.template : undefined);
      await db.updateOne(Recommendation, { _id: row.id }, { $set: reason ? { ...numbers, reason } : numbers });
      out.updated++;
    } else if (row.status === 'DISMISSED' || row.status === 'REJECTED') {
      const expired = !row.dismissedUntil || row.dismissedUntil.getTime() <= now.getTime();
      if (expired || (row.status === 'DISMISSED' && changedBy(row.basis, c.basis))) {
        const reason = reasonOutdated(row.reason, c) ? { reason: c.template } : {};
        await db.updateOne(Recommendation, { _id: row.id }, { $set: { ...numbers, ...reason, status: 'OPEN', dismissedUntil: null, dismissedReason: null } });
        out.reopened++;
      } else out.skipped++;
    } else out.skipped++; // with an approval, approved or done
  }
  logger.info({ merchantId: db.merchantId, ...out }, 'recommendation engine ran');
  return out;
}
