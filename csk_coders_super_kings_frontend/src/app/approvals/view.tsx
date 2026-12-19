"use client";

import React, { useMemo, useState } from "react";
import { Check, ClipboardCheck, ShieldCheck, X } from "lucide-react";
import { useSpendWise } from "@/context/SpendWiseContext";
import { ApprovalStage } from "@/types/spendwise";
import { Badge } from "@/components/ui/Badge";

const STAGE_FILTERS: ("All" | "Pending" | "Completed")[] = [
  "All",
  "Pending",
  "Completed",
];

function getStageBadgeVariant(stage: ApprovalStage) {
  switch (stage) {
    case "Approved":
      return "emerald";
    case "Rejected":
      return "rose";
    case "Pending App Owner":
      return "indigo";
    case "Pending Finance":
    case "Pending Procurement":
      return "amber";
  }
}

export default function ApprovalsPage() {
  const { approvals, activeRole, selectedDepartment, globalSearch, advanceApproval } =
    useSpendWise();
  const [filter, setFilter] = useState<"All" | "Pending" | "Completed">("All");

  const filtered = useMemo(() => {
    return approvals.filter((a) => {
      const deptMatch =
        selectedDepartment === "All" || a.department === selectedDepartment;
      const q = globalSearch.trim().toLowerCase();
      const searchMatch =
        !q ||
        a.appName.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q);
      const statusMatch =
        filter === "All" ||
        (filter === "Pending" && a.stage !== "Approved" && a.stage !== "Rejected") ||
        (filter === "Completed" && (a.stage === "Approved" || a.stage === "Rejected"));
      return deptMatch && searchMatch && statusMatch;
    });
  }, [approvals, selectedDepartment, globalSearch, filter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Approval Workflows
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Route license changes across App Owners, Finance, and Procurement with full
            auditability.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800">
          <ShieldCheck className="h-4 w-4 text-indigo-600" />
          Acting as: {activeRole}
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2">
        {STAGE_FILTERS.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              filter === tab
                ? "bg-slate-900 text-white"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Approval Queue */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            No approval requests match your current filter.
          </div>
        ) : (
          filtered.map((item) => {
            const isTerminal = item.stage === "Approved" || item.stage === "Rejected";
            const canAct = item.approverRole === activeRole;
            return (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={getStageBadgeVariant(item.stage)}>
                      <ClipboardCheck className="h-3 w-3" />
                      {item.stage}
                    </Badge>
                    <Badge variant="neutral">{item.actionType}</Badge>
                    <span className="text-xs font-semibold text-slate-700">
                      {item.appName}
                    </span>
                    <span className="text-xs text-slate-400">
                      &middot; {item.department}
                    </span>
                  </div>

                  <p className="text-base font-bold text-slate-900">{item.summary}</p>
                  {item.notes && <p className="text-xs text-slate-600">{item.notes}</p>}

                  <p className="text-[11px] text-slate-400">
                    Requested by {item.requestedBy} on {item.requestedAt} &middot; Current
                    reviewer: <strong>{item.approverRole}</strong>
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-4">
                  <div className="text-right">
                    <p className="text-[11px] uppercase tracking-wider text-slate-400">
                      Annual Savings
                    </p>
                    <p className="text-lg font-bold text-emerald-600 tabular-nums">
                      ${item.annualSavings.toLocaleString()}/yr
                    </p>
                  </div>

                  {!isTerminal && !canAct && (
                    <p className="max-w-[11rem] rounded-lg border border-dashed border-slate-200 px-3 py-2 text-[11px] leading-snug text-slate-500">
                      Waiting on a <strong className="text-slate-700">{item.approverRole}</strong>
                    </p>
                  )}
                  {!isTerminal && canAct && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => advanceApproval(item.id, "reject")}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => advanceApproval(item.id, "approve")}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Approve Stage
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
