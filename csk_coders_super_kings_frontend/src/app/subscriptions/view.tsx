"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  Copy,
  Database,
  ExternalLink,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserMinus,
  X,
} from "lucide-react";
import { useSpendWise } from "@/context/SpendWiseContext";
import { Subscription, SubscriptionCategory } from "@/types/spendwise";
import { Badge } from "@/components/ui/Badge";
import { UtilizationBar } from "@/components/ui/UtilizationBar";

const CATEGORIES: ("All" | SubscriptionCategory)[] = [
  "All",
  "CRM",
  "Design",
  "Collaboration",
  "Engineering",
  "Productivity",
  "Marketing",
];

export default function SubscriptionsPage() {
  const {
    subscriptions,
    globalSearch,
    selectedDepartment,
    reclaimSeat,
    bulkReclaimWaste,
  } = useSpendWise();
  const [category, setCategory] = useState<"All" | SubscriptionCategory>("All");
  const [onlyWaste, setOnlyWaste] = useState(false);
  const [onlyShadowIt, setOnlyShadowIt] = useState(false);
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return subscriptions.filter((sub) => {
      const deptMatch =
        selectedDepartment === "All" || sub.department === selectedDepartment;
      const catMatch = category === "All" || sub.category === category;
      const q = globalSearch.trim().toLowerCase();
      const searchMatch =
        !q ||
        sub.name.toLowerCase().includes(q) ||
        sub.vendor.toLowerCase().includes(q) ||
        sub.owner.toLowerCase().includes(q);
      const wasteMatch =
        !onlyWaste ||
        sub.unusedSeats + sub.departedSeats > 10 ||
        Boolean(sub.duplicateWith);
      const shadowMatch = !onlyShadowIt || Boolean(sub.isShadowIt);
      return deptMatch && catMatch && searchMatch && wasteMatch && shadowMatch;
    });
  }, [
    subscriptions,
    selectedDepartment,
    category,
    globalSearch,
    onlyWaste,
    onlyShadowIt,
  ]);

  const activeSubscription: Subscription | undefined = useMemo(
    () => subscriptions.find((s) => s.id === selectedSubId),
    [subscriptions, selectedSubId]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">
            Software Subscriptions &amp; License Inventory
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Click any application to inspect user-level assignments, Shadow IT flags, and
            reclaim zombie seats.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={onlyWaste}
              onChange={(e) => setOnlyWaste(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-[#6366F1]"
            />
            High-waste / Duplicates
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs font-semibold text-rose-700">
            <input
              type="checkbox"
              checked={onlyShadowIt}
              onChange={(e) => setOnlyShadowIt(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-rose-300 text-rose-600"
            />
            Shadow IT Only
          </label>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              category === cat
                ? "bg-[#0B1022] text-white"
                : "border border-[#E2E8F0] bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Metronic Subscriptions Table */}
      <div className="kt-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#EEF1F7] bg-[#FAFAFC] text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <th className="px-5 py-3.5">Application</th>
                <th className="px-4 py-3.5">Department &amp; Owner</th>
                <th className="px-4 py-3.5">Annual Spend</th>
                <th className="px-4 py-3.5">Seat Utilization</th>
                <th className="px-4 py-3.5">Waste &amp; Risk Flags</th>
                <th className="px-4 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF1F7]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-xs text-slate-500">
                    No subscriptions match the current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((sub) => {
                  const reclaimable = sub.unusedSeats + sub.departedSeats;
                  const reclaimableDollars = reclaimable * sub.costPerSeatMonthly * 12;
                  return (
                    <tr
                      key={sub.id}
                      onClick={() => setSelectedSubId(sub.id)}
                      className="cursor-pointer transition hover:bg-sky-50/40"
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                              sub.isShadowIt
                                ? "bg-rose-100 text-rose-700"
                                : "bg-sky-50 text-[#6366F1]"
                            }`}
                          >
                            {sub.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <p className="font-semibold text-[#0F172A]">{sub.name}</p>
                            <p className="text-xs text-slate-500">
                              {sub.planTier} &middot; {sub.category}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-medium text-slate-800">{sub.department}</p>
                        <p className="text-xs text-slate-500">{sub.owner}</p>
                      </td>
                      <td className="px-4 py-4 tabular-nums">
                        <p className="font-semibold text-[#0F172A]">
                          ${sub.annualSpend.toLocaleString()}
                        </p>
                        <p className="text-xs text-slate-500">
                          ${sub.costPerSeatMonthly}/seat/mo
                        </p>
                      </td>
                      <td className="px-4 py-4">
                        <UtilizationBar
                          purchased={sub.purchasedSeats}
                          active={sub.activeSeats}
                          rarelyUsed={sub.rarelyUsedSeats}
                          unused={sub.unusedSeats}
                          departed={sub.departedSeats}
                        />
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex flex-wrap gap-1.5">
                          {sub.isShadowIt && (
                            <Badge variant="rose">
                              <ShieldAlert className="h-3 w-3" /> Shadow IT
                            </Badge>
                          )}
                          {reclaimable > 0 && (
                            <Badge variant="rose">
                              {reclaimable} unused (${reclaimableDollars.toLocaleString()}
                              /yr)
                            </Badge>
                          )}
                          {sub.departedSeats > 0 && (
                            <Badge variant="amber">
                              <UserMinus className="h-3 w-3" /> {sub.departedSeats}{" "}
                              departed
                            </Badge>
                          )}
                          {sub.duplicateWith && (
                            <Badge variant="azure">
                              <Copy className="h-3 w-3" /> Duplicate
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedSubId(sub.id);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Inspect <ExternalLink className="h-3 w-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Slide-Over Detail Drawer */}
      {activeSubscription && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setSelectedSubId(null)}
          />
          <div className="relative z-10 flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-[#EEF1F7] px-6 py-5">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-[#0F172A]">
                    {activeSubscription.name}
                  </h2>
                  <Badge variant="neutral">{activeSubscription.planTier}</Badge>
                  {activeSubscription.isShadowIt && (
                    <Badge variant="rose">Shadow IT</Badge>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Vendor: {activeSubscription.vendor} &middot; Owner:{" "}
                  {activeSubscription.owner} ({activeSubscription.ownerEmail})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSubId(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close drawer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto p-6">
              {/* Contract & Data Sources */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-[#EEF1F7] bg-[#FAFAFC] p-3">
                  <p className="text-[11px] font-medium text-slate-500">Annual Spend</p>
                  <p className="mt-1 text-base font-bold text-[#0F172A] tabular-nums">
                    ${activeSubscription.annualSpend.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-lg border border-[#EEF1F7] bg-[#FAFAFC] p-3">
                  <p className="text-[11px] font-medium text-slate-500">Renewal Date</p>
                  <p className="mt-1 text-base font-bold text-[#0F172A] tabular-nums">
                    {activeSubscription.renewalDate}
                  </p>
                </div>
                <div className="rounded-lg border border-[#EEF1F7] bg-[#FAFAFC] p-3">
                  <p className="text-[11px] font-medium text-slate-500">Auto-Renew</p>
                  <p className="mt-1 text-base font-bold text-[#0F172A]">
                    {activeSubscription.autoRenew ? "Enabled (Risk)" : "Manual"}
                  </p>
                </div>
              </div>

              {activeSubscription.unusedSeats + activeSubscription.departedSeats > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                  <div>
                    <p className="text-xs font-bold text-emerald-900">
                      {activeSubscription.unusedSeats + activeSubscription.departedSeats}{" "}
                      Reclaimable Zombie Seats
                    </p>
                    <p className="text-[11px] text-emerald-700">
                      Save $
                      {(
                        (activeSubscription.unusedSeats +
                          activeSubscription.departedSeats) *
                        activeSubscription.costPerSeatMonthly *
                        12
                      ).toLocaleString()}
                      /yr immediately by deprovisioning inactive seats.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => bulkReclaimWaste(activeSubscription.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Bulk Reclaim All
                  </button>
                </div>
              )}

              {activeSubscription.duplicateWith && (
                <div className="flex items-start gap-2.5 rounded-lg border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-900">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#6366F1]" />
                  <div>
                    <p className="font-semibold">Duplicate Tool Detected</p>
                    <p className="mt-0.5 text-sky-800">
                      Overlapping capabilities with{" "}
                      <strong>{activeSubscription.duplicateWith}</strong>. Consider
                      consolidating seats in AI Optimizations.
                    </p>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <Database className="h-3.5 w-3.5" />
                <span>Consolidated from:</span>
                {activeSubscription.sourceSystems.map((src) => (
                  <Badge key={src} variant="neutral">
                    {src}
                  </Badge>
                ))}
              </div>

              {/* User-Level License Assignments */}
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  Sampled License Assignments &amp; Activity
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Reclaim seats for departed or inactive (30d+) users to reduce renewal
                  commitments.
                </p>

                <div className="mt-3 divide-y divide-[#EEF1F7] rounded-xl border border-[#EEF1F7]">
                  {activeSubscription.users.length === 0 ? (
                    <p className="p-4 text-center text-xs text-slate-500">
                      All flagged inactive seats in this sample have been reclaimed.
                    </p>
                  ) : (
                    activeSubscription.users.map((user) => (
                      <div
                        key={user.id}
                        className="flex items-center justify-between gap-3 p-3.5"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-[#0F172A]">
                              {user.name}
                            </p>
                            <Badge
                              variant={
                                user.status === "Active"
                                  ? "emerald"
                                  : user.status === "Rarely Used"
                                    ? "amber"
                                    : "rose"
                              }
                            >
                              {user.status}
                            </Badge>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {user.role} &middot; {user.department} &middot; Last active{" "}
                            {user.lastActiveDaysAgo === 0
                              ? "today"
                              : `${user.lastActiveDaysAgo}d ago`}
                          </p>
                        </div>

                        {user.status !== "Active" && (
                          <button
                            type="button"
                            onClick={() => reclaimSeat(activeSubscription.id, user.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Reclaim (${user.monthlyCost * 12}/yr)
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
