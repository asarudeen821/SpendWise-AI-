"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, CheckCircle2 } from "lucide-react";
import { useSpendWise } from "@/context/SpendWiseContext";
import { RenewalDecision } from "@/types/spendwise";
import { Badge } from "@/components/ui/Badge";
import { daysUntil, formatDaysLeft } from "@/lib/insights";

const DECISIONS: RenewalDecision[] = [
  "Pending Review",
  "Renegotiate",
  "Renew As-Is",
  "Cancel",
];

export default function RenewalsPage() {
  const { renewals, selectedDepartment, globalSearch, updateRenewalDecision } =
    useSpendWise();
  const [windowFilter, setWindowFilter] = useState<"All" | "30" | "60" | "90">("All");

  const filtered = useMemo(() => {
    return renewals.filter((r) => {
      const deptMatch =
        selectedDepartment === "All" || r.department === selectedDepartment;
      const q = globalSearch.trim().toLowerCase();
      const searchMatch =
        !q ||
        r.appName.toLowerCase().includes(q) ||
        r.vendor.toLowerCase().includes(q) ||
        r.owner.toLowerCase().includes(q);
      const winMatch =
        windowFilter === "All" || r.daysUntilRenewal <= Number(windowFilter);
      return deptMatch && searchMatch && winMatch;
    });
  }, [renewals, selectedDepartment, globalSearch, windowFilter]);

  const criticalCount = renewals.filter((r) => r.daysUntilRenewal <= 30).length;
  const reviewCount = renewals.filter(
    (r) => r.daysUntilRenewal > 30 && r.daysUntilRenewal <= 60
  ).length;
  const totalAtRisk = renewals
    .filter((r) => r.daysUntilRenewal <= 60)
    .reduce((sum, r) => sum + r.annualSpend, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Renewal Calendar &amp; Contract Hub
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Catch auto-renewals before notice deadlines and align contract decisions with
            actual usage.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {(["All", "30", "60", "90"] as const).map((win) => (
            <button
              key={win}
              type="button"
              onClick={() => setWindowFilter(win)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                windowFilter === win
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {win === "All" ? "All Contracts" : `≤ ${win} Days`}
            </button>
          ))}
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-rose-700">
            Critical (≤ 30 Days)
          </p>
          <p className="mt-1 text-2xl font-bold text-rose-900 tabular-nums">
            {criticalCount} contracts
          </p>
          <p className="mt-0.5 text-xs text-rose-700">Immediate notice check required</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">
            Action Needed (31–60 Days)
          </p>
          <p className="mt-1 text-2xl font-bold text-amber-900 tabular-nums">
            {reviewCount} contracts
          </p>
          <p className="mt-0.5 text-xs text-amber-700">Ideal window to renegotiate seats</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            60-Day Renewal Exposure
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            ${totalAtRisk.toLocaleString()}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Total committed value under review</p>
        </div>
      </div>

      {/* Renewals Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-5 py-3.5">Application &amp; Owner</th>
                <th className="px-4 py-3.5">Renewal &amp; Notice Cutoff</th>
                <th className="px-4 py-3.5">Annual Value</th>
                <th className="px-4 py-3.5">Reclaimable Waste</th>
                <th className="px-4 py-3.5">Auto-Renew</th>
                <th className="px-4 py-3.5">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-4">
                    <p className="font-semibold text-slate-900">{item.appName}</p>
                    <p className="text-xs text-slate-500">
                      {item.department} &middot; {item.owner}
                    </p>
                  </td>
                  <td className="px-4 py-4 tabular-nums">
                    <div className="flex items-center gap-2">
                      <CalendarClock className="h-4 w-4 text-slate-400" />
                      <span className="font-medium text-slate-800">
                        {item.renewalDate}
                      </span>
                      <Badge
                        variant={
                          item.daysUntilRenewal <= 30
                            ? "rose"
                            : item.daysUntilRenewal <= 60
                              ? "amber"
                              : "neutral"
                        }
                      >
                        {formatDaysLeft(item.daysUntilRenewal)}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Notice deadline: {item.noticeDeadline}
                      {daysUntil(item.noticeDeadline) < 0 && (
                        <span className="ml-1 font-semibold text-rose-600">(passed)</span>
                      )}
                    </p>
                  </td>
                  <td className="px-4 py-4 font-semibold text-slate-900 tabular-nums">
                    ${item.annualSpend.toLocaleString()}
                  </td>
                  <td className="px-4 py-4 tabular-nums">
                    {item.potentialSavings > 0 ? (
                      <span className="font-semibold text-emerald-600">
                        ${item.potentialSavings.toLocaleString()}/yr
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">Minimal</span>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    {item.autoRenew ? (
                      <Badge variant="rose">
                        <AlertTriangle className="h-3 w-3" /> Auto-Renew On
                      </Badge>
                    ) : (
                      <Badge variant="emerald">
                        <CheckCircle2 className="h-3 w-3" /> Manual
                      </Badge>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    <select
                      value={item.decision}
                      onChange={(e) =>
                        updateRenewalDecision(item.id, e.target.value as RenewalDecision)
                      }
                      aria-label={`Renewal decision for ${item.appName}`}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
                    >
                      {DECISIONS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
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
