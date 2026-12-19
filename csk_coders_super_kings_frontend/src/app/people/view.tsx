"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Clock,
  Grid3x3,
  LayoutGrid,
  Search,
  ShieldAlert,
  UserCheck,
  UserMinus,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useSpendWise } from "@/context/SpendWiseContext";
import { KpiCard } from "@/components/ui/KpiCard";
import { Badge } from "@/components/ui/Badge";
import {
  EmployeeHealth,
  EmployeeProfile,
  buildEmployeeDirectory,
  isIdleStatus,
} from "@/lib/insights";
import { LicenseUserStatus } from "@/types/spendwise";

type HealthFilter = "All" | EmployeeHealth;
type ViewMode = "cards" | "matrix";

const HEALTH_FILTERS: HealthFilter[] = ["All", "Has idle licenses", "Offboarded", "Healthy"];

const STATUS_STYLE: Record<LicenseUserStatus, { badge: "emerald" | "amber" | "rose" | "neutral"; cell: string }> = {
  Active: { badge: "emerald", cell: "bg-emerald-500" },
  "Rarely Used": { badge: "amber", cell: "bg-amber-400" },
  "Unused (30d+)": { badge: "rose", cell: "bg-rose-500" },
  Departed: { badge: "neutral", cell: "bg-slate-700" },
};

const HEALTH_BADGE: Record<EmployeeHealth, "emerald" | "amber" | "rose"> = {
  Healthy: "emerald",
  "Has idle licenses": "amber",
  Offboarded: "rose",
};

const AVATAR_GRADIENTS = [
  "from-indigo-500 to-violet-500",
  "from-sky-500 to-cyan-500",
  "from-emerald-500 to-teal-500",
  "from-amber-400 to-orange-500",
  "from-pink-500 to-rose-500",
];

function Avatar({ name, size = "md" }: { name: string; size?: "md" | "lg" }) {
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  const hash = Array.from(name).reduce((s, ch) => s + ch.charCodeAt(0), 0);
  const gradient = AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
  const dims = size === "lg" ? "h-14 w-14 text-lg" : "h-10 w-10 text-sm";
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-2xl bg-linear-to-br font-bold text-white shadow-md ${gradient} ${dims}`}
    >
      {initials}
    </span>
  );
}

function lastSeen(days: number) {
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${days}d ago`;
}

export default function PeoplePage() {
  const { subscriptions, globalSearch, selectedDepartment, reclaimSeat } = useSpendWise();
  const [healthFilter, setHealthFilter] = useState<HealthFilter>("All");
  const [localSearch, setLocalSearch] = useState("");
  const [view, setView] = useState<ViewMode>("cards");
  const [selectedEmail, setSelectedEmail] = useState<string | null>(null);

  const directory = useMemo(() => buildEmployeeDirectory(subscriptions), [subscriptions]);

  const filtered = useMemo(() => {
    const q = `${globalSearch} ${localSearch}`.trim().toLowerCase();
    const terms = q.split(/\s+/).filter(Boolean);
    return directory.filter((p) => {
      if (healthFilter !== "All" && p.health !== healthFilter) return false;
      if (selectedDepartment !== "All" && p.department !== selectedDepartment) return false;
      if (terms.length === 0) return true;
      const haystack = [p.name, p.email, p.department, p.title, ...p.licenses.map((l) => l.appName)]
        .join(" ")
        .toLowerCase();
      return terms.every((t) => haystack.includes(t));
    });
  }, [directory, healthFilter, selectedDepartment, globalSearch, localSearch]);

  const stats = useMemo(() => {
    const idle = directory.filter((p) => p.idleLicenseCount > 0);
    const offboarded = directory.filter((p) => p.health === "Offboarded");
    const idleMonthly = directory.reduce((s, p) => s + p.idleMonthlyCost, 0);
    return { idle, offboarded, idleMonthly };
  }, [directory]);

  // Apps shown as matrix columns: only apps held by people in the current view
  const matrixApps = useMemo(() => {
    const seen = new Map<string, string>();
    for (const p of filtered) for (const l of p.licenses) seen.set(l.subscriptionId, l.appName);
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [filtered]);

  const selected: EmployeeProfile | undefined = directory.find(
    (p) => p.email.toLowerCase() === selectedEmail?.toLowerCase()
  );

  // Close drawer with Escape
  useEffect(() => {
    if (!selectedEmail) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedEmail(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedEmail]);

  const reclaimAllIdle = (person: EmployeeProfile) => {
    person.licenses
      .filter((l) => isIdleStatus(l.status))
      .forEach((l) => reclaimSeat(l.subscriptionId, l.userId));
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">People &amp; License Access</h1>
          <p className="mt-1 text-sm text-slate-500">
            Who holds which licenses, when they last used them, and what idle access is costing you.
          </p>
        </div>
        <div className="flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs" role="tablist">
          {(
            [
              { id: "cards", label: "People", icon: LayoutGrid },
              { id: "matrix", label: "Access matrix", icon: Grid3x3 },
            ] as const
          ).map((v) => {
            const Icon = v.icon;
            const active = view === v.id;
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setView(v.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active ? "bg-brand-gradient text-white shadow" : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {v.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="License Holders Tracked"
          value={`${directory.length}`}
          subtitle="From SSO / usage telemetry"
          icon={Users}
          accent="indigo"
        />
        <KpiCard
          title="People With Idle Licenses"
          value={`${stats.idle.length}`}
          subtitle="Unused 30d+ or departed"
          icon={Clock}
          accent="amber"
        />
        <KpiCard
          title="Offboarded, Still Licensed"
          value={`${stats.offboarded.length}`}
          subtitle="Security & cost risk"
          icon={ShieldAlert}
          accent="rose"
        />
        <KpiCard
          title="Idle License Cost"
          value={`$${(stats.idleMonthly * 12).toLocaleString()}`}
          subtitle={`$${stats.idleMonthly.toLocaleString()} per month`}
          icon={Wallet}
          accent="emerald"
        />
      </div>

      {/* Filters */}
      <div className="kt-card flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex flex-wrap gap-1.5">
          {HEALTH_FILTERS.map((f) => {
            const count = f === "All" ? directory.length : directory.filter((p) => p.health === f).length;
            const active = healthFilter === f;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setHealthFilter(f)}
                aria-pressed={active}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {f} <span className="ml-1 opacity-60 tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            placeholder="Find a person or app..."
            aria-label="Find a person or app"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-8 text-xs focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10 focus:outline-none"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="kt-card flex flex-col items-center gap-2 p-10 text-center">
          <UserCheck className="h-8 w-8 text-emerald-500" />
          <p className="text-sm font-semibold text-slate-800">No people match these filters</p>
          <p className="text-xs text-slate-500">Try clearing the search or choosing another filter.</p>
        </div>
      ) : view === "cards" ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((p, i) => (
            <button
              key={p.email}
              type="button"
              onClick={() => setSelectedEmail(p.email)}
              className="kt-card card-hover animate-fade-up flex flex-col gap-4 p-4 text-left"
              style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}
            >
              <div className="flex items-start gap-3">
                <Avatar name={p.name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900">{p.name}</p>
                  <p className="truncate text-xs text-slate-500">
                    {p.title} · {p.department}
                  </p>
                </div>
                <Badge variant={HEALTH_BADGE[p.health]}>{p.health}</Badge>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {p.licenses.map((l) => (
                  <span
                    key={l.userId}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700"
                    title={`${l.status} · last active ${lastSeen(l.lastActiveDaysAgo)}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${STATUS_STYLE[l.status].cell}`} />
                    {l.appName}
                  </span>
                ))}
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                <span className="text-slate-500">
                  Last active <strong className="text-slate-800">{lastSeen(p.lastActiveDaysAgo)}</strong>
                </span>
                <span className="tabular-nums">
                  <strong className="text-slate-900">${p.monthlyCost}</strong>
                  <span className="text-slate-400">/mo</span>
                  {p.idleMonthlyCost > 0 && (
                    <span className="ml-2 font-semibold text-rose-600">${p.idleMonthlyCost} idle</span>
                  )}
                </span>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="kt-card overflow-x-auto p-4">
          <div className="mb-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
            {(Object.keys(STATUS_STYLE) as LicenseUserStatus[]).map((s) => (
              <span key={s} className="flex items-center gap-1.5">
                <span className={`h-3 w-3 rounded ${STATUS_STYLE[s].cell}`} />
                {s}
              </span>
            ))}
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded border border-dashed border-slate-300" /> No license
            </span>
          </div>
          <table className="w-full border-separate border-spacing-1 text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 bg-white px-2 py-1 text-left font-semibold text-slate-500">
                  Person
                </th>
                {matrixApps.map((app) => (
                  <th key={app.id} className="h-28 px-1 align-bottom font-semibold text-slate-500">
                    <span className="inline-block origin-bottom-left translate-x-3 -rotate-45 whitespace-nowrap">
                      {app.name}
                    </span>
                  </th>
                ))}
                <th className="px-2 py-1 text-right font-semibold text-slate-500">$/mo</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr key={p.email}>
                  <td className="sticky left-0 bg-white px-2 py-1">
                    <button
                      type="button"
                      onClick={() => setSelectedEmail(p.email)}
                      className="text-left font-medium whitespace-nowrap text-slate-800 hover:text-indigo-600"
                    >
                      {p.name}
                    </button>
                  </td>
                  {matrixApps.map((app) => {
                    const lic = p.licenses.find((l) => l.subscriptionId === app.id);
                    return (
                      <td key={app.id} className="p-0">
                        {lic ? (
                          <div
                            className={`mx-auto h-7 w-7 rounded-lg ${STATUS_STYLE[lic.status].cell} shadow-sm`}
                            title={`${app.name}: ${lic.status} · ${lastSeen(lic.lastActiveDaysAgo)}`}
                          />
                        ) : (
                          <div className="mx-auto h-7 w-7 rounded-lg border border-dashed border-slate-200" />
                        )}
                      </td>
                    );
                  })}
                  <td className="px-2 text-right font-semibold text-slate-800 tabular-nums">
                    ${p.monthlyCost}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-[11px] text-slate-400">
        Showing license holders with usage records from connected SSO and app telemetry.
      </p>

      {/* Detail drawer */}
      {selected && (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`${selected.name} licenses`}>
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs" onClick={() => setSelectedEmail(null)} />
          <aside className="animate-fade-up relative flex h-full w-full max-w-md flex-col overflow-y-auto bg-white shadow-2xl">
            <div className="bg-hero-gradient p-6 text-white">
              <div className="flex items-start justify-between">
                <Avatar name={selected.name} size="lg" />
                <button
                  type="button"
                  onClick={() => setSelectedEmail(null)}
                  className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <h2 className="mt-3 text-xl font-bold">{selected.name}</h2>
              <p className="text-sm text-indigo-100/80">
                {selected.title} · {selected.department}
              </p>
              <p className="text-xs text-indigo-200/70">{selected.email}</p>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                {[
                  { k: "Licenses", v: `${selected.licenses.length}` },
                  { k: "Monthly", v: `$${selected.monthlyCost}` },
                  { k: "Idle / yr", v: `$${(selected.idleMonthlyCost * 12).toLocaleString()}` },
                ].map((s) => (
                  <div key={s.k} className="rounded-xl bg-white/10 px-2 py-2">
                    <p className="font-display text-base font-bold tabular-nums">{s.v}</p>
                    <p className="text-[10px] text-indigo-100/70 uppercase">{s.k}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex-1 space-y-3 p-5">
              <p className="text-xs font-bold tracking-wider text-slate-400 uppercase">Assigned licenses</p>
              {selected.licenses.map((l) => (
                <div key={l.userId} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{l.appName}</p>
                    <p className="text-xs text-slate-500">
                      {l.category} · last active {lastSeen(l.lastActiveDaysAgo)} · ${l.monthlyCost}/mo
                    </p>
                    <div className="mt-1.5">
                      <Badge variant={STATUS_STYLE[l.status].badge}>{l.status}</Badge>
                    </div>
                  </div>
                  {l.status !== "Active" && (
                    <button
                      type="button"
                      onClick={() => reclaimSeat(l.subscriptionId, l.userId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100"
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                      Reclaim
                    </button>
                  )}
                </div>
              ))}
            </div>

            {selected.idleLicenseCount > 0 && (
              <div className="border-t border-slate-100 p-5">
                <button
                  type="button"
                  onClick={() => reclaimAllIdle(selected)}
                  className="btn-primary w-full justify-center px-4 py-2.5 text-sm"
                >
                  <UserMinus className="h-4 w-4" />
                  Reclaim {selected.idleLicenseCount} idle license
                  {selected.idleLicenseCount === 1 ? "" : "s"} · save $
                  {(selected.idleMonthlyCost * 12).toLocaleString()}/yr
                </button>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
