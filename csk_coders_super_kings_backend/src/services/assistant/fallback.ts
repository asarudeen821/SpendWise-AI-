import { daysLeftInMonth } from './format';
import type { ToolName } from './tools';

/**
 * Keyword router used when no model is configured, or both models fail or time out.
 * It picks one read-only tool (and its arguments) from the question; the tool's templated answer is
 * then sent, so the person still gets a real, data-backed answer.
 */
export interface RoutedQuestion {
  tool: ToolName;
  args: Record<string, unknown>;
}

const DAY_WINDOW = /\b(?:next|coming|within)\s+(\d{1,3})\s+days?\b/i;

function windowDays(q: string, fallback: number): number {
  const m = q.match(DAY_WINDOW);
  if (m) return Math.min(365, Math.max(1, Number(m[1])));
  if (/\bthis month\b/i.test(q)) return daysLeftInMonth();
  if (/\b(this|next) week\b/i.test(q)) return 7;
  if (/\bquarter\b/i.test(q)) return 90;
  if (/\bnext month\b/i.test(q)) return 60;
  return fallback;
}

/** "Who is using Adobe Creative Cloud?" -> "Adobe Creative Cloud" */
function appAfter(q: string): string | undefined {
  const m = q.match(/\b(?:using|uses|use of|usage of|users of|for|of)\s+([A-Z0-9][\w.+&-]*(?:\s+[A-Z0-9][\w.+&-]*){0,3})/);
  return m?.[1]?.replace(/[?.!,]+$/, '');
}

const TEAMS = /\b(engineering|sales|marketing|finance|hr|operations|support|product)\b/i;

export function routeQuestion(question: string): RoutedQuestion {
  const q = question.trim();

  if (/\b(left|leaver|leavers|ex-employee|former|offboard|still has seats|still have seats)\b/i.test(q)) {
    return { tool: 'findLeaversWithSeats', args: {} };
  }
  if (/(licen[cs]e|seat)s?.*\b(nobody|no one|unused|idle|not used|inactive|wasted)\b|\b(unused|idle|inactive|wasted)\b.*\b(licen[cs]e|seat)s?|no sign-?in/i.test(q)) {
    const m = q.match(/(\d{2,3})\s*days?/);
    return { tool: 'findUnusedSeats', args: m ? { days: Math.min(180, Math.max(30, Number(m[1]))) } : {} };
  }
  if (/\b(renew|renews|renewing|renewal|renewals|expir|contracts? end|ending)\w*/i.test(q)) {
    return { tool: 'getRenewals', args: { days: windowDays(q, 60) } };
  }
  if (/\b(save|saving|savings|recommend\w*|cut costs?|reduce)\b/i.test(q)) {
    const type = /duplicate|overlap/i.test(q) ? 'DUPLICATE_APP'
      : /downgrade|plan/i.test(q) ? 'DOWNGRADE_PLAN'
      : /negotiat/i.test(q) ? 'RENEWAL_NEGOTIATION'
      : undefined;
    return { tool: 'getRecommendations', args: type ? { type } : {} };
  }
  if (/\b(who is using|who uses|usage|used by|adoption|active users?)\b/i.test(q) || TEAMS.test(q)) {
    const team = q.match(TEAMS)?.[1];
    const app = team ? undefined : appAfter(q);
    return { tool: 'getUsage', args: app ? { app } : team ? { team } : {} };
  }
  if (/\b(software|subscriptions?|apps?|tools?|paying for|vendors?)\b/i.test(q)) {
    return { tool: 'listSubscriptions', args: { sort: 'cost', limit: 5 } };
  }
  return { tool: 'getSpendSummary', args: {} };
}

/** "Nova" in "How much does Nova spend?" when the person belongs to Nova Retail but is asking from Acme. */
export function mentionsOtherCompany(question: string, otherCompanyNames: string[]): string | undefined {
  const q = question.toLowerCase();
  return otherCompanyNames.find((name) => {
    const full = name.toLowerCase();
    const first = full.split(/\s+/)[0];
    return q.includes(full) || (first.length >= 4 && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(q));
  });
}
