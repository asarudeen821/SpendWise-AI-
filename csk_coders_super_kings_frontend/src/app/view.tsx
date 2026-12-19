"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  DollarSign,
  Layers,
  PiggyBank,
  Sparkles,
  UserX,
  Users,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useSpendWise } from "@/context/SpendWiseContext";
import { PILOT_TREND_DATA } from "@/data/mockData";
import { KpiCard } from "@/components/ui/KpiCard";
import { Badge } from "@/components/ui/Badge";
import {
  DEFAULT_SCENARIO,
  annualWaste,
  buildEmployeeDirectory,
  computeHealthScore,
  formatCompactCurrency,
  formatDaysLeft,
  simulateSavings,
  spendByCategory,
  wasteSeats,
} from "@/lib/insights";

const CATEGORY_COLORS: Record<string, string> = {
  CRM: "#6366F1",
  Design: "#EC4899",
  Collaboration: "#06B6D4",
  Engineering: "#8B5CF6",
  Productivity: "#10B981",
  Marketing: "#F59E0B",
};

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function HealthRing({ score, grade }: { score: number; grade: string }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const offset = c - (Math.max(0, Math.min(100, score)) / 100) * c;
  return (
    <div className="relative h-36 w-36 shrink-0">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden>
        <defs>
          <linearGradient id="health-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#34D399" />
            <stop offset="100%" stopColor="#22D3EE" />
          </linearGradient>
        </defs>
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="10" />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke="url(#health-grad)"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 0.8s ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-display text-3xl font-bold text-white tabular-nums">{score}</span>
        <span className="text-[10px] font-semibold tracking-wider text-emerald-300 uppercase">
          {grade}
        </span>
      </div>
    </div>
  );
}

export default function OverviewDashboardPage() {
  const { user, isOwner } = useAuth();
  const {
    subscriptions,
    recommendations,
    renewals,
    selectedDepartment,
    globalSearch,
    totals,
    activity,
    sampleData,
    clearWorkspace,
    setAddModalOpen,
    online,
  } = useSpendWise();

  const filteredSubs = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return subscriptions.filter((sub) => {
      const deptMatch = selectedDepartment === "All" || sub.department === selectedDepartment;
      const searchMatch =
        !q ||
        sub.name.toLowerCase().includes(q) ||
        sub.vendor.toLowerCase().includes(q) ||
        sub.owner.toLowerCase().includes(q);
      return deptMatch && searchMatch;
    });
  }, [subscriptions, selectedDepartment, globalSearch]);

  const filteredIds = useMemo(() => new Set(filteredSubs.map((s) => s.id)), [filteredSubs]);
  const filteredRenewals = useMemo(
    () => renewals.filter((r) => filteredIds.has(r.subscriptionId)),
    [renewals, filteredIds]
  );

  const insight = useMemo(() => {
    const spend = filteredSubs.reduce((s, x) => s + x.annualSpend, 0);
    const categories = spendByCategory(filteredSubs);
    const people = buildEmployeeDirectory(filteredSubs);
    const idlePeople = people.filter((p) => p.idleLicenseCount > 0);
    const idleSeats = filteredSubs.reduce((s, x) => s + wasteSeats(x), 0);
    const waste = filteredSubs.reduce((s, x) => s + annualWaste(x), 0);
    const upcoming = filteredRenewals.filter(
      (r) => r.daysUntilRenewal >= 0 && r.daysUntilRenewal <= 60
    );
    const upcomingSpend = upcoming.reduce((s, r) => s + r.annualSpend, 0);
    const savings = simulateSavings(filteredSubs, DEFAULT_SCENARIO);
    const health = computeHealthScore(filteredSubs, filteredRenewals);
    return {
      spend,
      categories,
      people,
      idlePeople,
      idleSeats,
      waste,
      upcoming,
      upcomingSpend,
      savings,
      health,
    };
  }, [filteredSubs, filteredRenewals]);

  const departmentBreakdown = useMemo(() => {
    const map = new Map<string, { spend: number; waste: number }>();
    for (const sub of filteredSubs) {
      const current = map.get(sub.department) ?? { spend: 0, waste: 0 };
      map.set(sub.department, {
        spend: current.spend + sub.annualSpend,
        waste: current.waste + annualWaste(sub),
      });
    }
    return Array.from(map.entries())
      .map(([department, vals]) => ({ department, ...vals }))
      .sort((a, b) => b.spend - a.spend);
  }, [filteredSubs]);

  const maxDeptSpend = Math.max(1, ...departmentBreakdown.map((d) => d.spend));
  const maxTrendSpend = Math.max(...PILOT_TREND_DATA.map((p) => p.baselineSpend));

  const timelineRenewals = filteredRenewals.filter(
    (r) => r.daysUntilRenewal >= 0 && r.daysUntilRenewal <= 90
  );
  const topRecommendations = recommendations
    .filter((r) => r.status === "Open" && filteredIds.has(r.subscriptionId))
    .slice(0, 3);

  // Conic-gradient donut for category spend
  const donutStops = insight.categories
    .map((c, i) => {
      const before = insight.categories.slice(0, i).reduce((s, x) => s + x.spend, 0);
      const start = (before / Math.max(1, insight.spend)) * 360;
      const end = ((before + c.spend) / Math.max(1, insight.spend)) * 360;
      return `${CATEGORY_COLORS[c.category] ?? "#94A3B8"} ${start}deg ${end}deg`;
    })
    .join(", ");

  const nextRenewal = insight.upcoming[0];
  const firstName = user?.name?.split(" ")[0] ?? "there";
  const isFiltered = selectedDepartment !== "All" || globalSearch.trim() !== "";

  const questions = [
    {
      n: 1,
      q: "What are we paying for?",
      value: formatCompactCurrency(insight.spend),
      unit: "/yr",
      detail: `${filteredSubs.length} apps · top: ${insight.categories[0]?.category ?? "—"}`,
      href: "/subscriptions",
      icon: Layers,
      tone: "from-indigo-500 to-violet-500",
    },
    {
      n: 2,
      q: "Who is using them?",
      value: `${insight.people.length}`,
      unit: " people",
      detail: `${insight.idlePeople.length} hold idle licenses`,
      href: "/people",
      icon: Users,
      tone: "from-sky-500 to-cyan-500",
    },
    {
      n: 3,
      q: "What is nobody using?",
      value: `${insight.idleSeats}`,
      unit: " seats",
      detail: `${formatCompactCurrency(insight.waste)}/yr paid for idle seats`,
      href: "/optimizations",
      icon: UserX,
      tone: "from-rose-500 to-pink-500",
    },
    {
      n: 4,
      q: "What renews soon?",
      value: `${insight.upcoming.length}`,
      unit: " in 60d",
      detail: nextRenewal
        ? `Next: ${nextRenewal.appName.split(" ")[0]} · ${formatDaysLeft(nextRenewal.daysUntilRenewal)}`
        : "Nothing due in 60 days",
      href: "/renewals",
      icon: CalendarClock,
      tone: "from-amber-400 to-orange-500",
    },
    {
      n: 5,
      q: "How much can we save?",
      value: formatCompactCurrency(insight.savings.total),
      unit: "/yr",
      detail: `${insight.savings.currentSpend > 0 ? Math.round((insight.savings.total / insight.savings.currentSpend) * 100) : 0}% of spend · simulate →`,
      href: "/savings",
      icon: PiggyBank,
      tone: "from-emerald-500 to-teal-500",
    },
  ];

  const handleClear = () => {
    if (
      window.confirm(
        "Remove all sample data? Everyone in this workspace will start from an empty inventory. You can reload the sample later."
      )
    ) {
      void clearWorkspace();
    }
  };

  // First run after clearing the sample: a focused empty state instead of empty charts.
  if (subscriptions.length === 0) {
    return (
      <div className="mx-auto max-w-3xl py-10">
        <div className="kt-card overflow-hidden">
          <div className="bg-hero-gradient px-8 py-10 text-white">
            <p className="text-[11px] font-bold tracking-wider text-indigo-200 uppercase">Getting started</p>
            <h1 className="mt-2 text-3xl font-bold">Add your first subscription, {firstName}.</h1>
            <p className="mt-2 max-w-xl text-sm text-indigo-100/80">
              Start with the three tools you spend the most on. SpendWise works out idle seats, renewal deadlines and
              savings as soon as they&apos;re in.
            </p>
            <button type="button" onClick={() => setAddModalOpen(true)} className="btn-primary mt-6 px-5 py-2.5 text-sm">
              <Layers className="h-4 w-4" /> Add a subscription
            </button>
          </div>
          <ol className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {[
              { t: "Add your apps", d: "Seats, price per seat and renewal date — that's all we need." },
              { t: "Invite your team", d: "App owners, finance and procurement approve changes together." },
              { t: "Act before renewal", d: "Reclaim idle seats and renegotiate before the notice period ends." },
            ].map((s, i) => (
              <li key={s.t} className="p-6">
                <span className="text-xs font-bold text-indigo-500">0{i + 1}</span>
                <p className="mt-1 text-sm font-semibold text-slate-900">{s.t}</p>
                <p className="mt-1 text-xs text-slate-500">{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {sampleData && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-900">
          <p>
            <strong className="font-semibold">You&apos;re exploring sample data.</strong> Every number here is
            illustrative until you add your own subscriptions.
          </p>
          {isOwner && (
            <button
              type="button"
              onClick={handleClear}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
            >
              Start with an empty workspace
            </button>
          )}
        </div>
      )}

      {/* Hero */}
      <section className="bg-hero-gradient relative overflow-hidden rounded-3xl p-6 text-white shadow-xl shadow-indigo-950/20 sm:p-8">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:32px_32px]" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <p className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold text-indigo-100">
              <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              AI insight · {isFiltered ? "filtered view" : "all departments"}
            </p>
            <h1 className="mt-3 text-2xl font-bold sm:text-3xl">
              {greeting()}, {firstName}. You could save{" "}
              <span className="bg-linear-to-r from-emerald-300 to-cyan-300 bg-clip-text text-transparent">
                {formatCompactCurrency(insight.savings.total)}/yr
              </span>
            </h1>
            <p className="mt-2 text-sm text-indigo-100/80">
              {insight.idleSeats} paid seats are sitting idle and {insight.upcoming.length} contract
              {insight.upcoming.length === 1 ? "" : "s"} worth {formatCompactCurrency(insight.upcomingSpend)} renew in the
              next 60 days. Act before notice deadlines pass.
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <Link href="/optimizations" className="btn-primary px-4 py-2 text-xs">
                <Sparkles className="h-4 w-4" />
                Review {totals.openRecommendationsCount} AI recommendations
              </Link>
              <Link
                href="/savings"
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white backdrop-blur transition hover:bg-white/20"
              >
                Open savings simulator <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          <div className="flex items-center gap-5 rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur">
            <HealthRing score={insight.health.score} grade={insight.health.grade} />
            <div className="space-y-2.5">
              <p className="text-[11px] font-bold tracking-wider text-indigo-200 uppercase">
                SaaS Health Score
              </p>
              {insight.health.factors.map((f) => (
                <div key={f.label} className="w-44" title={f.hint}>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-indigo-100/80">{f.label}</span>
                    <span className="font-semibold tabular-nums">{f.score}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-linear-to-r from-emerald-400 to-cyan-400"
                      style={{ width: `${f.score}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* The five questions */}
      <section aria-labelledby="five-questions">
        <div className="mb-3 flex items-end justify-between">
          <div>
            <h2 id="five-questions" className="text-base font-bold text-slate-900">
              Your SaaS at a glance
            </h2>
            <p className="text-xs text-slate-500">
              Five questions every finance and IT team should be able to answer instantly.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {questions.map((item, i) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.n}
                href={item.href}
                className="kt-card card-hover group animate-fade-up relative flex flex-col overflow-hidden p-4"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-xl bg-linear-to-br text-white shadow-md ${item.tone}`}
                  >
                    <Icon className="h-4.5 w-4.5" />
                  </span>
                  <span className="text-[10px] font-bold text-slate-300">Q{item.n}</span>
                </div>
                <p className="mt-3 text-xs font-semibold text-slate-500">{item.q}</p>
                <p className="font-display mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                  {item.value}
                  <span className="text-sm font-semibold text-slate-400">{item.unit}</span>
                </p>
                <p className="mt-1 flex-1 text-[11px] text-slate-500">{item.detail}</p>
                <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 opacity-80 transition group-hover:gap-2 group-hover:opacity-100">
                  Explore <ArrowRight className="h-3 w-3" />
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="Total Annual SaaS Spend"
          value={`$${totals.annualSpend.toLocaleString()}`}
          subtitle={`${subscriptions.length} active vendor contracts`}
          icon={DollarSign}
          accent="indigo"
        />
        <KpiCard
          title="Identified Annual Savings"
          value={`$${totals.identifiedSavings.toLocaleString()}`}
          subtitle={`${totals.annualSpend > 0 ? Math.round((totals.identifiedSavings / totals.annualSpend) * 100) : 0}% of total SaaS spend`}
          icon={PiggyBank}
          accent="emerald"
          trend={`$${totals.realizedSavings.toLocaleString()} approved`}
        />
        <KpiCard
          title="License Utilization"
          value={`${totals.utilizationPct}%`}
          subtitle={`${totals.activeSeats.toLocaleString()} / ${totals.totalSeats.toLocaleString()} seats active`}
          icon={Users}
          accent="amber"
        />
        <KpiCard
          title="Upcoming Renewals (≤45d)"
          value={`${totals.urgentRenewalsCount}`}
          subtitle="Contracts requiring timely review"
          icon={CalendarClock}
          accent="rose"
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Spend by category donut */}
        <div className={`kt-card p-5 ${sampleData ? "lg:col-span-4" : "lg:col-span-12"}`}>
          <h2 className="text-base font-semibold text-slate-900">Where the money goes</h2>
          <p className="text-xs text-slate-500">Annual spend by software category</p>
          <div className="mt-5 flex items-center gap-5">
            <div
              className="relative h-36 w-36 shrink-0 rounded-full"
              style={{ background: donutStops ? `conic-gradient(${donutStops})` : "#E2E8F0" }}
              role="img"
              aria-label="Spend by category donut chart"
            >
              <div className="absolute inset-4 flex flex-col items-center justify-center rounded-full bg-white">
                <span className="font-display text-lg font-bold text-slate-900 tabular-nums">
                  {formatCompactCurrency(insight.spend)}
                </span>
                <span className="text-[10px] text-slate-400">per year</span>
              </div>
            </div>
            <ul className="flex-1 space-y-2">
              {insight.categories.map((c) => (
                <li key={c.category} className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-2 text-slate-600">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: CATEGORY_COLORS[c.category] ?? "#94A3B8" }}
                    />
                    {c.category}
                  </span>
                  <span className="font-semibold text-slate-800 tabular-nums">
                    {Math.round((c.spend / Math.max(1, insight.spend)) * 100)}%
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Pilot Spend vs Optimized Spend (illustrative — sample workspaces only) */}
        {sampleData && (
        <div className="kt-card p-5 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Monthly Spend: Baseline vs. AI-Optimized
              </h2>
              <p className="text-xs text-slate-500">
                6-month pilot trajectory comparing unoptimized run-rate vs. reclaimed spend
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-slate-600">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                Baseline
              </span>
              <span className="flex items-center gap-1.5 font-medium text-indigo-600">
                <span className="bg-brand-gradient h-2.5 w-2.5 rounded-full" />
                Optimized
              </span>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-6 items-end gap-3 pt-2">
            {PILOT_TREND_DATA.map((pt) => {
              const baseH = Math.round((pt.baselineSpend / maxTrendSpend) * 150);
              const optH = Math.round((pt.optimizedSpend / maxTrendSpend) * 150);
              return (
                <div key={pt.month} className="group flex flex-col items-center gap-2">
                  <div className="flex h-40 items-end gap-1.5">
                    <div
                      className="w-4 rounded-t-lg bg-slate-200 transition-all group-hover:bg-slate-300 sm:w-6"
                      style={{ height: `${baseH}px` }}
                      title={`Baseline: $${pt.baselineSpend.toLocaleString()}/mo`}
                    />
                    <div
                      className="w-4 rounded-t-lg bg-linear-to-t from-indigo-500 to-violet-400 shadow-md shadow-indigo-500/20 transition-all sm:w-6"
                      style={{ height: `${optH}px` }}
                      title={`Optimized: $${pt.optimizedSpend.toLocaleString()}/mo`}
                    />
                  </div>
                  <div className="text-center">
                    <p className="text-xs font-medium text-slate-700">{pt.month}</p>
                    <p className="text-[11px] font-semibold text-emerald-600 tabular-nums">
                      {pt.realizedSavings > 0
                        ? `-$${(pt.realizedSavings / 1000).toFixed(1)}k`
                        : "—"}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        )}
      </div>

      {/* Renewal timeline + department */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="kt-card p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Renewal radar · next 90 days</h2>
              <p className="text-xs text-slate-500">
                Each marker is a contract. Red markers auto-renew if nobody acts.
              </p>
            </div>
            <Link
              href="/renewals"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Renewal hub <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {/* Timeline track */}
          <div className="relative mt-8 mb-2 h-14">
            <div className="absolute top-6 right-0 left-0 h-1.5 rounded-full bg-linear-to-r from-rose-200 via-amber-200 to-emerald-200" />
            {[0, 30, 60, 90].map((d) => (
              <span
                key={d}
                className="absolute top-10 -translate-x-1/2 text-[10px] font-medium text-slate-400"
                style={{ left: `${(d / 90) * 100}%` }}
              >
                {d === 0 ? "Today" : `${d}d`}
              </span>
            ))}
            {timelineRenewals.map((r) => (
              <Link
                key={r.id}
                href="/renewals"
                className={`group absolute top-4 h-5 w-5 -translate-x-1/2 rounded-full border-2 border-white shadow-md transition hover:scale-125 ${
                  r.autoRenew ? "bg-rose-500" : "bg-indigo-500"
                }`}
                style={{ left: `${(r.daysUntilRenewal / 90) * 100}%` }}
                aria-label={`${r.appName} renews in ${r.daysUntilRenewal} days`}
              >
                <span className="pointer-events-none absolute bottom-7 left-1/2 hidden -translate-x-1/2 rounded-lg bg-slate-900 px-2 py-1 text-[10px] whitespace-nowrap text-white group-hover:block">
                  {r.appName} · {r.daysUntilRenewal}d · ${r.annualSpend.toLocaleString()}
                </span>
              </Link>
            ))}
          </div>

          <div className="mt-4 divide-y divide-slate-100">
            {timelineRenewals.slice(0, 4).map((ren) => (
              <div key={ren.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-slate-900">{ren.appName}</p>
                    {ren.autoRenew && (
                      <Badge variant="rose">
                        <AlertTriangle className="h-3 w-3" /> Auto-renew
                      </Badge>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Owner: {ren.owner} &middot; Notice by {ren.noticeDeadline}
                  </p>
                </div>
                <div className="text-right">
                  <Badge variant={ren.daysUntilRenewal <= 30 ? "rose" : "amber"}>
                    {formatDaysLeft(ren.daysUntilRenewal)}
                  </Badge>
                  <p className="mt-1 text-xs font-semibold text-slate-700 tabular-nums">
                    ${ren.annualSpend.toLocaleString()}/yr
                  </p>
                </div>
              </div>
            ))}
            {timelineRenewals.length === 0 && (
              <p className="py-4 text-sm text-slate-500">No renewals in the next 90 days.</p>
            )}
          </div>
        </div>

        <div className="kt-card p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Spend &amp; Waste by Department
              </h2>
              <p className="text-xs text-slate-500">Annual spend vs. unused / departed seats</p>
            </div>
            <Link
              href="/subscriptions"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Inspect all &rarr;
            </Link>
          </div>

          <div className="mt-5 space-y-4">
            {departmentBreakdown.map((dept) => {
              const widthPct = Math.round((dept.spend / maxDeptSpend) * 100);
              const wastePct = Math.min(widthPct, Math.round((dept.waste / maxDeptSpend) * 100));
              return (
                <div key={dept.department}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">{dept.department}</span>
                    <span className="text-slate-500 tabular-nums">
                      <strong className="text-slate-900">${dept.spend.toLocaleString()}</strong> /{" "}
                      <span className="font-medium text-rose-600">
                        ${dept.waste.toLocaleString()} waste
                      </span>
                    </span>
                  </div>
                  <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="bg-brand-gradient h-full rounded-full"
                      style={{ width: `${widthPct}%` }}
                    />
                    <div
                      className="absolute top-0 h-full rounded-r-full bg-rose-500/90"
                      style={{ width: `${wastePct}%`, left: `${Math.max(0, widthPct - wastePct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {departmentBreakdown.length === 0 && (
              <p className="text-sm text-slate-500">No subscriptions match the current filter.</p>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Top AI Recommendations */}
      <div className="kt-card p-5 xl:col-span-8">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Top AI Optimization Opportunities
          </h2>
          <Link
            href="/optimizations"
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
          >
            View all <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
          {topRecommendations.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800 md:col-span-3 xl:col-span-1 2xl:col-span-3">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              All top AI recommendations have been routed or approved!
            </div>
          ) : (
            topRecommendations.map((rec) => (
              <div
                key={rec.id}
                className="card-hover flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-linear-to-br from-white to-indigo-50/40 p-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <Badge variant="indigo">{rec.actionType}</Badge>
                    <span className="text-xs font-medium text-slate-500">{rec.appName}</span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-slate-900">{rec.title}</p>
                </div>
                <div className="flex items-end justify-between">
                  <div className="w-24">
                    <p className="text-[10px] text-slate-400">AI confidence</p>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="bg-brand-gradient h-full rounded-full"
                        style={{ width: `${rec.confidenceScore}%` }}
                      />
                    </div>
                    <p className="mt-0.5 text-[10px] font-semibold text-slate-600 tabular-nums">
                      {rec.confidenceScore}%
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-display text-lg font-bold text-emerald-600 tabular-nums">
                      +${rec.estimatedAnnualSavings.toLocaleString()}
                    </p>
                    <p className="text-[10px] text-slate-400">est. / year</p>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Live team activity */}
      <div className="kt-card flex flex-col p-5 xl:col-span-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Team activity</h2>
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
            <span className="live-dot h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {online.length} online
          </span>
        </div>
        <ul className="mt-4 max-h-80 flex-1 space-y-3 overflow-y-auto pr-1">
          {activity.length === 0 && (
            <li className="text-sm text-slate-500">Changes made by anyone in the workspace show up here instantly.</li>
          )}
          {activity.slice(0, 12).map((item) => (
            <li key={item.id} className="animate-fade-up flex gap-3">
              <span
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                  item.tone === "success"
                    ? "bg-emerald-500"
                    : item.tone === "warning"
                      ? "bg-amber-500"
                      : item.tone === "error"
                        ? "bg-rose-500"
                        : "bg-indigo-400"
                }`}
              />
              <div className="min-w-0">
                <p className="text-[13px] leading-snug text-slate-700">
                  <strong className="font-semibold text-slate-900">
                    {item.actorId === user?.id ? "You" : item.actorName}
                  </strong>{" "}
                  {item.message}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">{timeAgo(item.createdAt)}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      </div>
    </div>
  );
}

function timeAgo(iso: string): string {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days}d ago`;
}
