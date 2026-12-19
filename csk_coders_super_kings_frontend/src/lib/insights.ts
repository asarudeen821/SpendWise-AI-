import type {
  LicenseUserStatus,
  RenewalItem,
  Subscription,
  SubscriptionCategory,
} from '@/types/spendwise';

/* ------------------------------------------------------------------ */
/* Dates — always computed from the real current day (local time)      */
/* ------------------------------------------------------------------ */

const DAY_MS = 24 * 60 * 60 * 1000;

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function todayIso(): string {
  return toIsoDate(startOfToday());
}

/** Whole days from today until the ISO date (negative when in the past). */
export function daysUntil(iso: string): number {
  return Math.round((parseIsoDate(iso).getTime() - startOfToday().getTime()) / DAY_MS);
}

export function addDaysIso(iso: string, days: number): string {
  const date = parseIsoDate(iso);
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

export function formatDaysLeft(days: number): string {
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return 'Today';
  return `${days}d left`;
}

export function formatShortDate(iso: string): string {
  return parseIsoDate(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/* ------------------------------------------------------------------ */
/* Money helpers                                                        */
/* ------------------------------------------------------------------ */

export function formatCurrency(value: number): string {
  return `$${Math.round(value).toLocaleString()}`;
}

export function formatCompactCurrency(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `$${Math.round(value / 1000)}k`;
  if (abs >= 1_000) return `$${(value / 1000).toFixed(1)}k`;
  return `$${Math.round(value)}`;
}

/** Annual cost of seats nobody uses (unused 30d+ and departed employees). */
export function wasteSeats(sub: Subscription): number {
  return sub.unusedSeats + sub.departedSeats;
}

export function annualWaste(sub: Subscription): number {
  return wasteSeats(sub) * sub.costPerSeatMonthly * 12;
}

/* ------------------------------------------------------------------ */
/* Q1 — What are we paying for? (spend by category)                    */
/* ------------------------------------------------------------------ */

export interface CategorySpend {
  category: SubscriptionCategory;
  spend: number;
  apps: number;
}

export function spendByCategory(subs: Subscription[]): CategorySpend[] {
  const map = new Map<SubscriptionCategory, CategorySpend>();
  for (const sub of subs) {
    const current = map.get(sub.category) ?? { category: sub.category, spend: 0, apps: 0 };
    current.spend += sub.annualSpend;
    current.apps += 1;
    map.set(sub.category, current);
  }
  return Array.from(map.values()).sort((a, b) => b.spend - a.spend);
}

/* ------------------------------------------------------------------ */
/* Q2 — Which employees use which subscriptions?                       */
/* ------------------------------------------------------------------ */

export const STATUS_SEVERITY: Record<LicenseUserStatus, number> = {
  Active: 0,
  'Rarely Used': 1,
  'Unused (30d+)': 2,
  Departed: 3,
};

export interface EmployeeLicense {
  subscriptionId: string;
  userId: string;
  appName: string;
  category: SubscriptionCategory;
  status: LicenseUserStatus;
  lastActiveDaysAgo: number;
  monthlyCost: number;
}

export type EmployeeHealth = 'Healthy' | 'Has idle licenses' | 'Offboarded';

export interface EmployeeProfile {
  email: string;
  name: string;
  department: string;
  title: string;
  licenses: EmployeeLicense[];
  monthlyCost: number;
  idleMonthlyCost: number;
  idleLicenseCount: number;
  lastActiveDaysAgo: number;
  health: EmployeeHealth;
}

/** Idle = a seat nobody is using: unused 30d+ or held by a departed employee. */
export function isIdleStatus(status: LicenseUserStatus): boolean {
  return status === 'Unused (30d+)' || status === 'Departed';
}

export function buildEmployeeDirectory(subs: Subscription[]): EmployeeProfile[] {
  const map = new Map<string, EmployeeProfile>();

  for (const sub of subs) {
    for (const user of sub.users) {
      const key = user.email.toLowerCase();
      const profile =
        map.get(key) ??
        ({
          email: user.email,
          name: user.name,
          department: user.department,
          title: user.role,
          licenses: [],
          monthlyCost: 0,
          idleMonthlyCost: 0,
          idleLicenseCount: 0,
          lastActiveDaysAgo: Number.POSITIVE_INFINITY,
          health: 'Healthy',
        } satisfies EmployeeProfile);

      profile.licenses.push({
        subscriptionId: sub.id,
        userId: user.id,
        appName: sub.name,
        category: sub.category,
        status: user.status,
        lastActiveDaysAgo: user.lastActiveDaysAgo,
        monthlyCost: user.monthlyCost,
      });
      profile.monthlyCost += user.monthlyCost;
      if (isIdleStatus(user.status)) {
        profile.idleMonthlyCost += user.monthlyCost;
        profile.idleLicenseCount += 1;
      }
      profile.lastActiveDaysAgo = Math.min(profile.lastActiveDaysAgo, user.lastActiveDaysAgo);
      if (user.status === 'Departed') profile.title = user.role;
      map.set(key, profile);
    }
  }

  return Array.from(map.values())
    .map((p) => {
      const departed = p.licenses.some((l) => l.status === 'Departed');
      const health: EmployeeHealth = departed
        ? 'Offboarded'
        : p.idleLicenseCount > 0
          ? 'Has idle licenses'
          : 'Healthy';
      return {
        ...p,
        health,
        licenses: [...p.licenses].sort(
          (a, b) => STATUS_SEVERITY[b.status] - STATUS_SEVERITY[a.status],
        ),
      };
    })
    .sort((a, b) => b.idleMonthlyCost - a.idleMonthlyCost || b.monthlyCost - a.monthlyCost);
}

/* ------------------------------------------------------------------ */
/* Q5 — How much can we save? (scenario simulator)                     */
/* ------------------------------------------------------------------ */

export interface SavingsScenario {
  reclaimDeparted: boolean;
  reclaimUnused: boolean;
  /** Seats kept spare for new hires, as % of purchased seats. */
  headroomPct: number;
  downgradeRarelyUsed: boolean;
  /** Price difference between current tier and the lower tier. */
  downgradeDiscountPct: number;
  consolidateDuplicates: boolean;
  cancelShadowIt: boolean;
  /** Discount targeted when renegotiating renewals inside the window. */
  renegotiatePct: number;
  renegotiateWindowDays: number;
}

export const DEFAULT_SCENARIO: SavingsScenario = {
  reclaimDeparted: true,
  reclaimUnused: true,
  headroomPct: 5,
  downgradeRarelyUsed: true,
  downgradeDiscountPct: 35,
  consolidateDuplicates: true,
  cancelShadowIt: true,
  renegotiatePct: 8,
  renegotiateWindowDays: 90,
};

export type SavingsLever =
  'departed' | 'unused' | 'downgrade' | 'consolidate' | 'shadow' | 'renegotiate';

export const LEVER_LABELS: Record<SavingsLever, string> = {
  departed: 'Reclaim departed seats',
  unused: 'Reclaim unused seats',
  downgrade: 'Downgrade light users',
  consolidate: 'Consolidate duplicates',
  shadow: 'Cancel Shadow IT',
  renegotiate: 'Renegotiate renewals',
};

export interface SubscriptionSavings {
  subscription: Subscription;
  levers: Record<SavingsLever, number>;
  seatsRemoved: number;
  total: number;
  projectedSpend: number;
  headline: string;
}

export interface SavingsResult {
  rows: SubscriptionSavings[];
  byLever: Record<SavingsLever, number>;
  total: number;
  currentSpend: number;
  projectedSpend: number;
  seatsRemoved: number;
}

function emptyLevers(): Record<SavingsLever, number> {
  return { departed: 0, unused: 0, downgrade: 0, consolidate: 0, shadow: 0, renegotiate: 0 };
}

/**
 * Picks which side of a duplicate pair to retire. When both apps point at
 * each other (e.g. Notion ↔ Confluence) only the one with fewer active users
 * is retired, so we never cancel both tools.
 */
export function duplicatesToRetire(subs: Subscription[]): Set<string> {
  const retire = new Set<string>();
  const norm = (s: string) => s.toLowerCase();

  for (const sub of subs) {
    if (!sub.duplicateWith) continue;
    const target = subs.find(
      (other) =>
        other.id !== sub.id &&
        (norm(sub.duplicateWith!).includes(norm(other.name)) ||
          norm(other.name).includes(norm(sub.duplicateWith!))),
    );
    const isMutual =
      target?.duplicateWith &&
      (norm(target.duplicateWith).includes(norm(sub.name)) ||
        norm(sub.name).includes(norm(target.duplicateWith)));

    if (target && isMutual) {
      const loser =
        sub.activeSeats < target.activeSeats ||
        (sub.activeSeats === target.activeSeats && sub.annualSpend <= target.annualSpend)
          ? sub
          : target;
      retire.add(loser.id);
    } else {
      retire.add(sub.id);
    }
  }
  return retire;
}

export function simulateSavings(subs: Subscription[], scenario: SavingsScenario): SavingsResult {
  const retire = scenario.consolidateDuplicates ? duplicatesToRetire(subs) : new Set<string>();
  const byLever = emptyLevers();

  const rows: SubscriptionSavings[] = subs.map((sub) => {
    const levers = emptyLevers();
    const seatYear = sub.costPerSeatMonthly * 12;
    let seatsRemoved = 0;
    let headline = 'Keep as-is';

    if (scenario.cancelShadowIt && sub.isShadowIt) {
      levers.shadow = sub.annualSpend;
      seatsRemoved = sub.purchasedSeats;
      headline = 'Cancel unmanaged Shadow IT';
    } else if (retire.has(sub.id)) {
      levers.consolidate = sub.annualSpend;
      seatsRemoved = sub.purchasedSeats;
      headline = `Consolidate onto ${sub.duplicateWith}`;
    } else {
      if (scenario.reclaimDeparted) {
        levers.departed = sub.departedSeats * seatYear;
        seatsRemoved += sub.departedSeats;
      }
      if (scenario.reclaimUnused) {
        const headroomSeats = Math.ceil((sub.purchasedSeats * scenario.headroomPct) / 100);
        const reclaimable = Math.max(0, sub.unusedSeats - headroomSeats);
        levers.unused = reclaimable * seatYear;
        seatsRemoved += reclaimable;
      }
      if (scenario.downgradeRarelyUsed) {
        levers.downgrade = sub.rarelyUsedSeats * seatYear * (scenario.downgradeDiscountPct / 100);
      }
      const remaining = sub.annualSpend - levers.departed - levers.unused - levers.downgrade;
      const days = daysUntil(sub.renewalDate);
      if (scenario.renegotiatePct > 0 && days >= 0 && days <= scenario.renegotiateWindowDays) {
        levers.renegotiate = Math.max(0, remaining) * (scenario.renegotiatePct / 100);
      }

      const parts: string[] = [];
      if (seatsRemoved > 0) parts.push(`Right-size by ${seatsRemoved} seats`);
      if (levers.downgrade > 0) parts.push(`downgrade ${sub.rarelyUsedSeats} light users`);
      if (levers.renegotiate > 0) parts.push('renegotiate at renewal');
      if (parts.length > 0) {
        headline = parts.join(', ');
        headline = headline.charAt(0).toUpperCase() + headline.slice(1);
      }
    }

    const total = Math.min(
      sub.annualSpend,
      Object.values(levers).reduce((sum, v) => sum + v, 0),
    );
    (Object.keys(levers) as SavingsLever[]).forEach((k) => (byLever[k] += levers[k]));

    return {
      subscription: sub,
      levers,
      seatsRemoved,
      total,
      projectedSpend: sub.annualSpend - total,
      headline,
    };
  });

  const currentSpend = subs.reduce((sum, s) => sum + s.annualSpend, 0);
  const total = rows.reduce((sum, r) => sum + r.total, 0);

  return {
    rows: rows.sort((a, b) => b.total - a.total),
    byLever,
    total,
    currentSpend,
    projectedSpend: currentSpend - total,
    seatsRemoved: rows.reduce((sum, r) => sum + r.seatsRemoved, 0),
  };
}

/* ------------------------------------------------------------------ */
/* SaaS health score (0–100) with an explainable breakdown             */
/* ------------------------------------------------------------------ */

export interface HealthFactor {
  label: string;
  score: number;
  hint: string;
}

export interface HealthScore {
  score: number;
  grade: 'Excellent' | 'Good' | 'Fair' | 'At risk';
  factors: HealthFactor[];
}

export function computeHealthScore(subs: Subscription[], renewals: RenewalItem[]): HealthScore {
  const purchased = subs.reduce((s, x) => s + x.purchasedSeats, 0);
  const active = subs.reduce((s, x) => s + x.activeSeats, 0);
  const spend = subs.reduce((s, x) => s + x.annualSpend, 0);
  const waste = subs.reduce((s, x) => s + annualWaste(x), 0);
  const shadowSpend = subs.filter((x) => x.isShadowIt).reduce((s, x) => s + x.annualSpend, 0);

  const utilization = purchased > 0 ? Math.round((active / purchased) * 100) : 100;
  const wastePct = spend > 0 ? waste / spend : 0;
  const wasteScore = Math.round(Math.max(0, 100 - wastePct * 300));
  const governance = spend > 0 ? Math.round(100 - (shadowSpend / spend) * 400) : 100;

  const upcoming = renewals.filter((r) => r.daysUntilRenewal >= 0 && r.daysUntilRenewal <= 60);
  const decided = upcoming.filter((r) => r.decision !== 'Pending Review').length;
  const readiness = upcoming.length > 0 ? Math.round((decided / upcoming.length) * 100) : 100;

  const factors: HealthFactor[] = [
    { label: 'Seat utilization', score: utilization, hint: `${utilization}% of paid seats active` },
    {
      label: 'Waste control',
      score: wasteScore,
      hint: `${Math.round(wastePct * 100)}% of spend is idle seats`,
    },
    {
      label: 'Renewal readiness',
      score: readiness,
      hint: `${decided}/${upcoming.length} renewals in 60d decided`,
    },
    {
      label: 'Governance',
      score: Math.max(0, Math.min(100, governance)),
      hint: `${subs.filter((x) => x.isShadowIt).length} Shadow IT app(s)`,
    },
  ];

  const score = Math.round(factors.reduce((s, f) => s + f.score, 0) / factors.length);
  const grade = score >= 85 ? 'Excellent' : score >= 70 ? 'Good' : score >= 55 ? 'Fair' : 'At risk';
  return { score, grade, factors };
}
