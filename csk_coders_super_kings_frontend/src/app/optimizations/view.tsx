"use client";

import React, { useMemo, useState } from "react";
import { CheckCircle2, Send, Sparkles, XCircle } from "lucide-react";
import { useSpendWise } from "@/context/SpendWiseContext";
import { OptimizationActionType } from "@/types/spendwise";
import { Badge } from "@/components/ui/Badge";

const ACTION_TABS: ("All" | OptimizationActionType)[] = [
  "All",
  "Reassign",
  "Downgrade",
  "Consolidate",
  "Cancel",
];

export default function OptimizationsPage() {
  const {
    recommendations,
    selectedDepartment,
    globalSearch,
    routeForApproval,
    dismissRecommendation,
  } = useSpendWise();
  const [activeTab, setActiveTab] = useState<"All" | OptimizationActionType>("All");

  const filtered = useMemo(() => {
    return recommendations.filter((rec) => {
      const tabMatch = activeTab === "All" || rec.actionType === activeTab;
      const deptMatch =
        selectedDepartment === "All" || rec.department === selectedDepartment;
      const q = globalSearch.trim().toLowerCase();
      const searchMatch =
        !q ||
        rec.appName.toLowerCase().includes(q) ||
        rec.title.toLowerCase().includes(q) ||
        rec.targetOwner.toLowerCase().includes(q);
      return tabMatch && deptMatch && searchMatch;
    });
  }, [recommendations, activeTab, selectedDepartment, globalSearch]);

  const openSavings = filtered
    .filter((r) => r.status === "Open")
    .reduce((sum, r) => sum + r.estimatedAnnualSavings, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            AI License Optimization Engine
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Actionable recommendations generated from usage telemetry, HR offboarding, and
            contract tiers.
          </p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-right">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
            Open Actionable Savings
          </p>
          <p className="text-lg font-bold text-emerald-800 tabular-nums">
            ${openSavings.toLocaleString()}/yr
          </p>
        </div>
      </div>

      {/* Action Type Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {ACTION_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              activeTab === tab
                ? "bg-indigo-600 text-white"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Recommendation Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {filtered.map((rec) => (
          <div
            key={rec.id}
            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant="indigo">
                    <Sparkles className="h-3 w-3" /> {rec.actionType}
                  </Badge>
                  <span className="text-xs font-semibold text-slate-600">
                    {rec.appName}
                  </span>
                </div>

                <Badge
                  variant={
                    rec.status === "Approved"
                      ? "emerald"
                      : rec.status === "Routed"
                        ? "amber"
                        : rec.status === "Dismissed"
                          ? "neutral"
                          : "indigo"
                  }
                >
                  {rec.status}
                </Badge>
              </div>

              <h2 className="mt-3 text-base font-bold text-slate-900">{rec.title}</h2>
              <p className="mt-1.5 text-sm text-slate-600">{rec.description}</p>

              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <span className="font-semibold text-slate-900">AI Rationale: </span>
                {rec.rationale}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <div className="flex items-center gap-5">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">
                    Est. Savings
                  </p>
                  <p className="text-lg font-bold text-emerald-600 tabular-nums">
                    ${rec.estimatedAnnualSavings.toLocaleString()}/yr
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">
                    Impacted
                  </p>
                  <p className="text-sm font-semibold text-slate-800 tabular-nums">
                    {rec.affectedSeats} seats
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">
                    Owner
                  </p>
                  <p className="text-sm font-medium text-slate-700">{rec.targetOwner}</p>
                </div>
              </div>

              {rec.status === "Open" ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => dismissRecommendation(rec.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Dismiss
                  </button>
                  <button
                    type="button"
                    onClick={() => routeForApproval(rec.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Route for Approval
                  </button>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  {rec.status === "Routed"
                    ? "In Approval Queue"
                    : rec.status === "Approved"
                      ? "Approved & Locked"
                      : "Dismissed"}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
