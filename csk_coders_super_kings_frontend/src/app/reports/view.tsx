"use client";

import React, { useMemo, useState } from "react";
import { Download, PiggyBank, Sliders, TrendingDown, Users } from "lucide-react";
import { useSpendWise } from "@/context/SpendWiseContext";
import { PILOT_TREND_DATA } from "@/data/mockData";
import { KpiCard } from "@/components/ui/KpiCard";

export default function ReportsPage() {
  const { subscriptions, totals, sampleData } = useSpendWise();

  // Interactive Pilot ROI Simulator state
  const [reclaimPct, setReclaimPct] = useState(85);
  const [consolidationPct, setConsolidationPct] = useState(70);

  const departmentReport = useMemo(() => {
    const map = new Map<
      string,
      { spend: number; seats: number; active: number; waste: number }
    >();

    for (const sub of subscriptions) {
      const curr = map.get(sub.department) ?? {
        spend: 0,
        seats: 0,
        active: 0,
        waste: 0,
      };
      const wasteDollars =
        (sub.unusedSeats + sub.departedSeats) * sub.costPerSeatMonthly * 12;
      map.set(sub.department, {
        spend: curr.spend + sub.annualSpend,
        seats: curr.seats + sub.purchasedSeats,
        active: curr.active + sub.activeSeats,
        waste: curr.waste + wasteDollars,
      });
    }

    return Array.from(map.entries())
      .map(([department, v]) => ({
        department,
        ...v,
        utilizationPct: v.seats > 0 ? Math.round((v.active / v.seats) * 100) : 0,
      }))
      .sort((a, b) => b.waste - a.waste);
  }, [subscriptions]);

  const simulatedSavings = useMemo(() => {
    const baseReclaim = Math.round(totals.identifiedSavings * 0.55 * (reclaimPct / 100));
    const baseConsolidate = Math.round(
      totals.identifiedSavings * 0.45 * (consolidationPct / 100)
    );
    return baseReclaim + baseConsolidate;
  }, [totals.identifiedSavings, reclaimPct, consolidationPct]);

  const simulatedPostPilotSpend = Math.max(0, totals.annualSpend - simulatedSavings);
  const reductionPct =
    totals.annualSpend > 0
      ? Math.round((simulatedSavings / totals.annualSpend) * 100)
      : 0;

  const exportCsv = () => {
    const headers = [
      "Application",
      "Vendor",
      "Department",
      "Owner",
      "Annual Spend ($)",
      "Purchased Seats",
      "Active Seats",
      "Unused + Departed Seats",
      "Renewal Date",
      "Auto Renew",
      "Shadow IT",
    ];
    const rows = subscriptions.map((s) => [
      `"${s.name}"`,
      `"${s.vendor}"`,
      `"${s.department}"`,
      `"${s.owner}"`,
      s.annualSpend,
      s.purchasedSeats,
      s.activeSeats,
      s.unusedSeats + s.departedSeats,
      s.renewalDate,
      s.autoRenew ? "Yes" : "No",
      s.isShadowIt ? "Yes" : "No",
    ]);

    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "spendwise-ai-pilot-report.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">
            Pilot Comparison &amp; Spend Reports
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Model what-if savings scenarios and compare baseline SaaS commitments against
            pilot outcomes.
          </p>
        </div>

        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0B1022] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#1A2142]"
        >
          <Download className="h-4 w-4" />
          Export CSV Report
        </button>
      </div>

      {/* Pilot Comparison Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard
          title="Current Baseline Spend"
          value={`$${totals.annualSpend.toLocaleString()}/yr`}
          subtitle="Pre-optimization annualized commitment"
          icon={TrendingDown}
          accent="azure"
        />
        <KpiCard
          title="Simulated Post-Pilot Spend"
          value={`$${simulatedPostPilotSpend.toLocaleString()}/yr`}
          subtitle={`${reductionPct}% total SaaS cost reduction`}
          icon={PiggyBank}
          accent="emerald"
          trend={`Save $${simulatedSavings.toLocaleString()}/yr`}
        />
        <KpiCard
          title="Org-Wide Seat Utilization"
          value={`${totals.utilizationPct}%`}
          subtitle={`${totals.activeSeats} active out of ${totals.totalSeats} paid`}
          icon={Users}
          accent="amber"
        />
      </div>

      {/* Interactive What-If Pilot ROI Simulator */}
      <div className="kt-card p-5">
        <div className="flex items-center gap-2">
          <div className="rounded-lg bg-sky-50 p-2 text-[#6366F1]">
            <Sliders className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#0F172A]">
              Interactive What-If Pilot ROI Simulator
            </h2>
            <p className="text-xs text-slate-500">
              Adjust adoption targets to forecast annual savings for Finance &amp;
              Procurement sign-off.
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-[#EEF1F7] bg-[#FAFAFC] p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">
                Unused &amp; Departed Seat Reclamation Target
              </span>
              <span className="font-bold text-[#6366F1] tabular-nums">{reclaimPct}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              value={reclaimPct}
              onChange={(e) => setReclaimPct(Number(e.target.value))}
              className="w-full accent-[#6366F1]"
            />
            <p className="text-[11px] text-slate-500">
              Percentage of flagged shelfware &amp; offboarded licenses reclaimed before
              renewal.
            </p>
          </div>

          <div className="space-y-2 rounded-xl border border-[#EEF1F7] bg-[#FAFAFC] p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">
                Duplicate Tool Consolidation &amp; Tier Downgrade
              </span>
              <span className="font-bold text-emerald-600 tabular-nums">
                {consolidationPct}%
              </span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              value={consolidationPct}
              onChange={(e) => setConsolidationPct(Number(e.target.value))}
              className="w-full accent-emerald-600"
            />
            <p className="text-[11px] text-slate-500">
              Percentage of overlapping apps (e.g. Zoom/Teams, Notion/Confluence)
              consolidated.
            </p>
          </div>
        </div>
      </div>

      {/* Monthly Pilot Trajectory Table (illustrative — sample workspaces only) */}
      {sampleData && (
      <div className="kt-card p-5">
        <h2 className="text-base font-bold text-[#0F172A]">
          6-Month Pilot Spend vs. Realized Savings
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#EEF1F7] text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <th className="py-3 pr-4">Month</th>
                <th className="px-4 py-3">Baseline Run-Rate</th>
                <th className="px-4 py-3">Optimized Run-Rate</th>
                <th className="px-4 py-3">Monthly Savings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF1F7] tabular-nums">
              {PILOT_TREND_DATA.map((pt) => (
                <tr key={pt.month}>
                  <td className="py-3 pr-4 font-semibold text-[#0F172A]">{pt.month}</td>
                  <td className="px-4 py-3 text-slate-600">
                    ${pt.baselineSpend.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[#0F172A]">
                    ${pt.optimizedSpend.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-semibold text-emerald-600">
                    {pt.realizedSavings > 0
                      ? `+$${pt.realizedSavings.toLocaleString()}`
                      : "$0"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Department Efficiency Leaderboard */}
      <div className="kt-card p-5">
        <h2 className="text-base font-bold text-[#0F172A]">
          Department Utilization &amp; Reclaimable Waste
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#EEF1F7] text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <th className="py-3 pr-4">Department</th>
                <th className="px-4 py-3">Annual Spend</th>
                <th className="px-4 py-3">Active / Paid Seats</th>
                <th className="px-4 py-3">Utilization</th>
                <th className="px-4 py-3">Reclaimable Waste</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF1F7] tabular-nums">
              {departmentReport.map((row) => (
                <tr key={row.department}>
                  <td className="py-3 pr-4 font-semibold text-[#0F172A]">
                    {row.department}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    ${row.spend.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {row.active} / {row.seats}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`font-semibold ${
                        row.utilizationPct >= 80
                          ? "text-emerald-600"
                          : row.utilizationPct >= 65
                            ? "text-amber-600"
                            : "text-rose-600"
                      }`}
                    >
                      {row.utilizationPct}%
                    </span>
                  </td>
                  <td className="px-4 py-3 font-semibold text-rose-600">
                    ${row.waste.toLocaleString()}/yr
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
