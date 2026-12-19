"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Gauge,
  Layers,
  PiggyBank,
  RotateCcw,
  Sparkles,
  TrendingDown,
} from "lucide-react";
import { useSpendWise } from "@/context/SpendWiseContext";
import {
  DEFAULT_SCENARIO,
  LEVER_LABELS,
  SavingsLever,
  SavingsScenario,
  formatCompactCurrency,
  formatCurrency,
  simulateSavings,
} from "@/lib/insights";

const LEVER_COLORS: Record<SavingsLever, string> = {
  departed: "#64748B",
  unused: "#F43F5E",
  downgrade: "#F59E0B",
  consolidate: "#8B5CF6",
  shadow: "#EC4899",
  renegotiate: "#06B6D4",
};

const PRESETS: { id: string; label: string; hint: string; scenario: SavingsScenario }[] = [
  {
    id: "conservative",
    label: "Conservative",
    hint: "Low-risk clean-up only",
    scenario: {
      reclaimDeparted: true,
      reclaimUnused: true,
      headroomPct: 15,
      downgradeRarelyUsed: false,
      downgradeDiscountPct: 35,
      consolidateDuplicates: false,
      cancelShadowIt: true,
      renegotiatePct: 3,
      renegotiateWindowDays: 60,
    },
  },
  { id: "balanced", label: "Balanced", hint: "Recommended starting point", scenario: DEFAULT_SCENARIO },
  {
    id: "aggressive",
    label: "Aggressive",
    hint: "Maximum savings, more change",
    scenario: {
      reclaimDeparted: true,
      reclaimUnused: true,
      headroomPct: 0,
      downgradeRarelyUsed: true,
      downgradeDiscountPct: 50,
      consolidateDuplicates: true,
      cancelShadowIt: true,
      renegotiatePct: 15,
      renegotiateWindowDays: 180,
    },
  },
];

function Toggle({
  checked,
  onChange,
  label,
  hint,
  color,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
  color: string;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl p-2.5 transition hover:bg-slate-50">
      <span className="flex items-start gap-2.5">
        <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        <span>
          <span className="block text-sm font-semibold text-slate-800">{label}</span>
          <span className="block text-[11px] text-slate-500">{hint}</span>
        </span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition ${
          checked ? "bg-brand-gradient" : "bg-slate-200"
        }`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${
            checked ? "left-[18px]" : "left-0.5"
          }`}
        />
      </button>
    </label>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  suffix,
  onChange,
  disabled,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix: string;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className={`px-2.5 py-1.5 ${disabled ? "opacity-40" : ""}`}>
      <div className="mb-1 flex justify-between text-[11px]">
        <span className="font-medium text-slate-600">{label}</span>
        <span className="font-bold text-indigo-600 tabular-nums">
          {value}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        className="range-brand"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export default function SavingsSimulatorPage() {
  const { subscriptions, selectedDepartment } = useSpendWise();
  const [scenario, setScenario] = useState<SavingsScenario>(DEFAULT_SCENARIO);

  const scopedSubs = useMemo(
    () =>
      selectedDepartment === "All"
        ? subscriptions
        : subscriptions.filter((s) => s.department === selectedDepartment),
    [subscriptions, selectedDepartment]
  );

  const result = useMemo(() => simulateSavings(scopedSubs, scenario), [scopedSubs, scenario]);

  const set = <K extends keyof SavingsScenario>(key: K, value: SavingsScenario[K]) =>
    setScenario((prev) => ({ ...prev, [key]: value }));

  const activePreset = PRESETS.find(
    (p) => JSON.stringify(p.scenario) === JSON.stringify(scenario)
  )?.id;

  const savingsPct =
    result.currentSpend > 0 ? Math.round((result.total / result.currentSpend) * 100) : 0;
  const levers = (Object.keys(LEVER_LABELS) as SavingsLever[]).filter((k) => result.byLever[k] > 0);
  const maxLever = Math.max(1, ...levers.map((k) => result.byLever[k]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Savings Simulator</h1>
          <p className="mt-1 text-sm text-slate-500">
            Model &ldquo;what if&rdquo; scenarios and see exactly where every dollar of savings comes from
            {selectedDepartment !== "All" && (
              <>
                {" "}
                for <strong className="text-slate-700">{selectedDepartment}</strong>
              </>
            )}
            .
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setScenario(p.scenario)}
              title={p.hint}
              aria-pressed={activePreset === p.id}
              className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                activePreset === p.id
                  ? "border-transparent bg-slate-900 text-white shadow-lg"
                  : "border-slate-200 bg-white text-slate-700 hover:border-indigo-200 hover:bg-indigo-50/50"
              }`}
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setScenario(DEFAULT_SCENARIO)}
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-50"
            aria-label="Reset scenario"
            title="Reset scenario"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Controls */}
        <div className="kt-card h-fit space-y-1 p-3 lg:sticky lg:top-32 lg:col-span-4">
          <p className="px-2.5 pt-1 pb-2 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
            Savings levers
          </p>
          <Toggle
            label="Reclaim departed seats"
            hint="Licenses still assigned to people who left"
            color={LEVER_COLORS.departed}
            checked={scenario.reclaimDeparted}
            onChange={(v) => set("reclaimDeparted", v)}
          />
          <Toggle
            label="Reclaim unused seats"
            hint="No sign-in for 30+ days"
            color={LEVER_COLORS.unused}
            checked={scenario.reclaimUnused}
            onChange={(v) => set("reclaimUnused", v)}
          />
          <Slider
            label="Keep spare seats for new hires"
            value={scenario.headroomPct}
            min={0}
            max={25}
            step={1}
            suffix="%"
            disabled={!scenario.reclaimUnused}
            onChange={(v) => set("headroomPct", v)}
          />
          <Toggle
            label="Downgrade light users"
            hint="Move rarely-used seats to a cheaper tier"
            color={LEVER_COLORS.downgrade}
            checked={scenario.downgradeRarelyUsed}
            onChange={(v) => set("downgradeRarelyUsed", v)}
          />
          <Slider
            label="Lower tier is cheaper by"
            value={scenario.downgradeDiscountPct}
            min={10}
            max={70}
            step={5}
            suffix="%"
            disabled={!scenario.downgradeRarelyUsed}
            onChange={(v) => set("downgradeDiscountPct", v)}
          />
          <Toggle
            label="Consolidate duplicate tools"
            hint="Retire the less-used app of each overlapping pair"
            color={LEVER_COLORS.consolidate}
            checked={scenario.consolidateDuplicates}
            onChange={(v) => set("consolidateDuplicates", v)}
          />
          <Toggle
            label="Cancel Shadow IT"
            hint="Unmanaged apps found on corporate cards"
            color={LEVER_COLORS.shadow}
            checked={scenario.cancelShadowIt}
            onChange={(v) => set("cancelShadowIt", v)}
          />
          <div className="mt-1 border-t border-slate-100 pt-2">
            <div className="flex items-center gap-2.5 px-2.5 pt-1">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: LEVER_COLORS.renegotiate }} />
              <span className="text-sm font-semibold text-slate-800">Renegotiate renewals</span>
            </div>
            <Slider
              label="Target discount"
              value={scenario.renegotiatePct}
              min={0}
              max={25}
              step={1}
              suffix="%"
              onChange={(v) => set("renegotiatePct", v)}
            />
            <Slider
              label="For contracts renewing within"
              value={scenario.renegotiateWindowDays}
              min={30}
              max={365}
              step={15}
              suffix=" days"
              disabled={scenario.renegotiatePct === 0}
              onChange={(v) => set("renegotiateWindowDays", v)}
            />
          </div>
        </div>

        {/* Results */}
        <div className="space-y-6 lg:col-span-8">
          <section className="bg-hero-gradient relative overflow-hidden rounded-3xl p-6 text-white shadow-xl shadow-indigo-950/20">
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-indigo-200 uppercase">
                  <PiggyBank className="h-3.5 w-3.5" /> Projected annual savings
                </p>
                <p className="font-display mt-2 bg-linear-to-r from-emerald-300 to-cyan-300 bg-clip-text text-5xl font-bold text-transparent tabular-nums">
                  {formatCurrency(result.total)}
                </p>
                <p className="mt-2 text-sm text-indigo-100/80">
                  {savingsPct}% of current spend · {result.seatsRemoved.toLocaleString()} seats removed ·{" "}
                  {formatCompactCurrency(result.total / 12)} back every month
                </p>
              </div>
              <div className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur">
                <div>
                  <p className="text-[10px] text-indigo-200 uppercase">Current spend</p>
                  <p className="font-display text-lg font-bold tabular-nums">
                    {formatCompactCurrency(result.currentSpend)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-emerald-300">
                  <TrendingDown className="h-4 w-4" />
                  <span className="text-xs font-semibold">−{savingsPct}%</span>
                </div>
                <div>
                  <p className="text-[10px] text-indigo-200 uppercase">Projected spend</p>
                  <p className="font-display text-lg font-bold tabular-nums">
                    {formatCompactCurrency(result.projectedSpend)}
                  </p>
                </div>
              </div>
            </div>

            {/* Stacked composition bar */}
            <div className="mt-6">
              <div className="flex h-4 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-white/25 transition-all duration-500"
                  style={{ width: `${(result.projectedSpend / Math.max(1, result.currentSpend)) * 100}%` }}
                  title={`Remaining spend ${formatCurrency(result.projectedSpend)}`}
                />
                {levers.map((k) => (
                  <div
                    key={k}
                    className="h-full transition-all duration-500"
                    style={{
                      width: `${(result.byLever[k] / Math.max(1, result.currentSpend)) * 100}%`,
                      backgroundColor: LEVER_COLORS[k],
                    }}
                    title={`${LEVER_LABELS[k]}: ${formatCurrency(result.byLever[k])}`}
                  />
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-indigo-100/80">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-white/40" /> Remaining spend
                </span>
                {levers.map((k) => (
                  <span key={k} className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: LEVER_COLORS[k] }} />
                    {LEVER_LABELS[k]}
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* Lever breakdown */}
          <div className="kt-card p-5">
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-indigo-500" />
              <h2 className="text-base font-semibold text-slate-900">Savings by lever</h2>
            </div>
            <div className="mt-4 space-y-3">
              {levers.length === 0 && (
                <p className="text-sm text-slate-500">Turn on at least one lever to see savings.</p>
              )}
              {levers.map((k) => (
                <div key={k}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-medium text-slate-700">{LEVER_LABELS[k]}</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {formatCurrency(result.byLever[k])}
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${(result.byLever[k] / maxLever) * 100}%`,
                        backgroundColor: LEVER_COLORS[k],
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Per-app plan */}
          <div className="kt-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 p-5 pb-3">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-indigo-500" />
                <h2 className="text-base font-semibold text-slate-900">Action plan by app</h2>
              </div>
              <Link
                href="/optimizations"
                className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
              >
                <Sparkles className="h-3.5 w-3.5" /> Turn into AI recommendations
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                  <tr>
                    <th className="px-5 py-2.5">App</th>
                    <th className="px-3 py-2.5">Suggested action</th>
                    <th className="px-3 py-2.5 text-right">Current</th>
                    <th className="px-3 py-2.5 text-right">Projected</th>
                    <th className="px-5 py-2.5 text-right">Savings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.rows.map((row) => {
                    const pct =
                      row.subscription.annualSpend > 0
                        ? Math.round((row.total / row.subscription.annualSpend) * 100)
                        : 0;
                    return (
                      <tr key={row.subscription.id} className="transition hover:bg-indigo-50/30">
                        <td className="px-5 py-3">
                          <p className="font-semibold text-slate-900">{row.subscription.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {row.subscription.department} · {row.subscription.category}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-600">{row.headline}</td>
                        <td className="px-3 py-3 text-right text-xs text-slate-500 tabular-nums">
                          {formatCompactCurrency(row.subscription.annualSpend)}
                        </td>
                        <td className="px-3 py-3 text-right text-xs font-medium text-slate-800 tabular-nums">
                          {formatCompactCurrency(row.projectedSpend)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          {row.total > 0 ? (
                            <>
                              <p className="font-bold text-emerald-600 tabular-nums">
                                {formatCurrency(row.total)}
                              </p>
                              <p className="text-[10px] text-slate-400">−{pct}%</p>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="border-t border-slate-100 px-5 py-3 text-[11px] text-slate-400">
              Estimates use current seat telemetry and list prices. Consolidation assumes the
              remaining tool has capacity for migrated users.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
