"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  Building2,
  Calculator,
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  ClipboardCheck,
  Compass,
  Info,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  TriangleAlert,
  UserCog,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useSpendWise } from "@/context/SpendWiseContext";
import { UserRole } from "@/types/spendwise";
import { AddSubscriptionModal } from "@/components/AddSubscriptionModal";
import { DemoGuide } from "@/components/DemoGuide";

const ROLES: UserRole[] = [
  "Procurement Lead",
  "IT / App Owner",
  "Finance Controller",
  "Executive",
];

const BASE_DEPARTMENTS = [
  "Sales",
  "Design",
  "Operations",
  "Engineering",
  "Product",
  "Marketing",
];

const AUTH_ROUTES = ["/login", "/register", "/forgot-password", "/verify-otp"];

const PAGE_META: Record<string, string> = {
  "/": "Executive Overview",
  "/subscriptions": "Subscriptions & License Inventory",
  "/people": "People & License Access",
  "/optimizations": "AI Optimization Engine",
  "/savings": "Savings Simulator",
  "/renewals": "Renewals & Contract Hub",
  "/approvals": "Approval Workflows",
  "/reports": "Pilot & ROI Reports",
  "/team": "Team & Access",
};

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(true);
  const closeGuide = useCallback(() => setGuideOpen(false), []);

  const isAuthRoute = AUTH_ROUTES.some((route) => pathname.startsWith(route));

  const {
    hydrated: authHydrated,
    isAuthenticated,
    user,
    isOwner,
    isDemo,
    activeTenant,
    tenants,
    switchTenant,
    logout,
  } = useAuth();

  const {
    activeRole,
    setActiveRole,
    globalSearch,
    setGlobalSearch,
    selectedDepartment,
    setSelectedDepartment,
    lastSyncedAt,
    isSyncing,
    syncTelemetry,
    resetDemoData,
    totals,
    toast,
    dismissToast,
    showToast,
    hydrated: workspaceReady,
    loadError,
    reload,
    liveStatus,
    online,
    addModalOpen,
    setAddModalOpen,
    subscriptions,
  } = useSpendWise();

  // Standard departments plus any used in this workspace's data.
  const departments = useMemo(() => {
    const extra = subscriptions.map((s) => s.department).filter((d) => d && !BASE_DEPARTMENTS.includes(d));
    return ["All", ...BASE_DEPARTMENTS, ...Array.from(new Set(extra)).sort()];
  }, [subscriptions]);
  const departmentValue = departments.includes(selectedDepartment) ? selectedDepartment : "All";

  const leaveDemoAndRegister = async () => {
    await logout().catch(() => undefined);
    router.replace("/register");
  };

  const handleSwitchTenant = (tenantId: string) => {
    switchTenant(tenantId).catch(() => showToast("Couldn't switch workspace. Please try again.", "error"));
  };

  const handleLogout = async () => {
    await logout().catch(() => undefined);
    router.replace("/login");
  };

  const handleReset = () => {
    if (window.confirm("Reload the sample data? This replaces everything in this workspace for all members.")) {
      void resetDemoData();
    }
  };

  useEffect(() => {
    if (authHydrated && !isAuthenticated && !isAuthRoute) {
      router.replace("/login");
    }
  }, [authHydrated, isAuthenticated, isAuthRoute, router]);

  if (isAuthRoute) {
    return <>{children}</>;
  }

  if (!authHydrated || !isAuthenticated || !workspaceReady) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        {loadError && isAuthenticated ? (
          <div className="kt-card max-w-sm p-6 text-center">
            <WifiOff className="mx-auto h-6 w-6 text-rose-500" />
            <p className="mt-3 text-sm font-semibold text-slate-900">We couldn&apos;t load your workspace</p>
            <p className="mt-1 text-xs text-slate-500">{loadError}</p>
            <button type="button" onClick={() => void reload()} className="btn-primary mt-4 px-4 py-2 text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Try again
            </button>
          </div>
        ) : (
          <div className="kt-card flex items-center gap-2.5 px-5 py-3 text-xs font-semibold text-slate-600">
            <RefreshCw className="h-4 w-4 animate-spin text-[#6366F1]" />
            {authHydrated && isAuthenticated
              ? `Opening ${activeTenant?.name ?? "your workspace"}…`
              : "Checking your session…"}
          </div>
        )}
      </div>
    );
  }

  const navGroups = [
    {
      label: "INSIGHTS",
      items: [
        { href: "/", label: "Executive Overview", icon: LayoutDashboard },
        { href: "/savings", label: "Savings Simulator", icon: Calculator },
      ],
    },
    {
      label: "INVENTORY",
      items: [
        {
          href: "/subscriptions",
          label: "Subscriptions",
          icon: Layers,
          badge: totals.shadowItCount > 0 ? totals.shadowItCount : undefined,
          badgeTone: "bg-rose-500/20 text-rose-300",
        },
        { href: "/people", label: "People & Access", icon: Users },
      ],
    },
    {
      label: "OPTIMIZE",
      items: [
        {
          href: "/optimizations",
          label: "AI Optimizations",
          icon: Sparkles,
          badge: totals.openRecommendationsCount,
          badgeTone: "bg-indigo-500/25 text-indigo-200",
        },
        {
          href: "/renewals",
          label: "Renewals & Contracts",
          icon: CalendarClock,
          badge: totals.urgentRenewalsCount,
          badgeTone: "bg-rose-500/20 text-rose-300",
        },
      ],
    },
    {
      label: "GOVERNANCE",
      items: [
        {
          href: "/approvals",
          label: "Approval Workflows",
          icon: ClipboardCheck,
          badge: totals.pendingApprovalsCount,
          badgeTone: "bg-amber-500/20 text-amber-300",
        },
        { href: "/reports", label: "Pilot & ROI Reports", icon: BarChart3 },
        { href: "/team", label: "Team & Access", icon: UserCog },
      ],
    },
  ];

  const pageTitle =
    PAGE_META[pathname] ??
    Object.entries(PAGE_META).find(
      ([href]) => href !== "/" && pathname.startsWith(href)
    )?.[1] ??
    "SpendWise AI";

  const sidebarContent = (
    <div className="sidebar-aurora flex h-full flex-col justify-between overflow-y-auto text-[#9899AC]">
      <div>
        {/* Brand Header */}
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <div className="bg-brand-gradient flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-lg shadow-indigo-500/30">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <p className="font-display text-sm font-bold tracking-tight text-white">
              SpendWise <span className="text-gradient">AI</span>
            </p>
            <p className="text-[11px] text-[#7E8299]">Multi-Tenant FinOps</p>
          </div>
        </div>

        {/* Active Tenant Switcher */}
        <div className="mx-3 mt-3 rounded-xl border border-white/10 bg-white/5 p-2.5 backdrop-blur">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#7E8299]">
            <Building2 className="h-3 w-3 text-indigo-300" />
            <span>Tenant Workspace</span>
          </div>
          <select
            value={activeTenant?.id ?? ""}
            onChange={(e) => handleSwitchTenant(e.target.value)}
            aria-label="Switch tenant workspace"
            className="w-full rounded-md bg-[#0B1022]/80 px-2 py-1 text-xs font-semibold text-white focus:ring-1 focus:ring-indigo-400 focus:outline-none"
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        {/* Grouped Navigation */}
        <div className="mt-4 space-y-5 px-3">
          {navGroups.map((group) => (
            <div key={group.label}>
              <p className="mb-1.5 px-3 text-[10px] font-bold tracking-widest text-[#5E6278]">
                {group.label}
              </p>
              <nav className="space-y-1">
                {group.items.map((item) => {
                  const isActive =
                    item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                  const Icon = item.icon;
                  const badge = "badge" in item ? item.badge : undefined;
                  const badgeTone = "badgeTone" in item ? item.badgeTone : "";
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      aria-current={isActive ? "page" : undefined}
                      className={`group relative flex items-center justify-between rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
                        isActive
                          ? "bg-white/10 text-white"
                          : "text-[#9899AC] hover:bg-white/5 hover:text-white"
                      }`}
                    >
                      {isActive && (
                        <span className="bg-brand-gradient absolute top-2 bottom-2 left-0 w-1 rounded-r-full" />
                      )}
                      <span className="flex items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 transition ${
                            isActive
                              ? "text-indigo-300"
                              : "text-[#7E8299] group-hover:text-slate-300"
                          }`}
                        />
                        {item.label}
                      </span>
                      {typeof badge === "number" && badge > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                            isActive ? "bg-brand-gradient text-white" : badgeTone
                          }`}
                        >
                          {badge}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom Savings Widget */}
      <Link
        href="/savings"
        onClick={() => setMobileOpen(false)}
        className="m-3 block rounded-2xl border border-white/10 bg-linear-to-br from-emerald-500/15 to-cyan-500/5 p-3.5 transition hover:border-emerald-400/40"
      >
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
            Pilot Savings Pool
          </p>
          <span className="live-dot h-2 w-2 rounded-full bg-emerald-400" />
        </div>
        <p className="font-display mt-1 text-lg font-bold text-white tabular-nums">
          ${totals.identifiedSavings.toLocaleString()}/yr
        </p>
        <p className="mt-0.5 text-[11px] text-[#9899AC] tabular-nums">
          ${totals.realizedSavings.toLocaleString()} approved &amp; locked
        </p>
        <p className="mt-2 text-[11px] font-semibold text-emerald-300">
          Open savings simulator &rarr;
        </p>
      </Link>
    </div>
  );

  return (
    <div className="flex min-h-screen text-[#0F172A]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-64">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header Bar */}
        <header className="glass sticky top-0 z-30 border-b border-slate-200/70">
          {isDemo && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 bg-slate-900 px-4 py-2 text-[12px] text-slate-300 sm:px-6">
              <p className="flex items-center gap-2">
                <span className="rounded bg-amber-300 px-1.5 py-px text-[10px] font-bold tracking-wider text-slate-900 uppercase">
                  Demo
                </span>
                <span>
                  You&apos;re <strong className="font-semibold text-white">{user?.name}</strong>, the workspace owner.
                  Everything works for real and resets when you sign out.
                </span>
              </p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setGuideOpen((v) => !v)}
                  aria-pressed={guideOpen}
                  className="inline-flex items-center gap-1.5 font-semibold text-white hover:text-amber-200"
                >
                  <Compass className="h-3.5 w-3.5" />
                  {guideOpen ? "Hide guide" : "Show guide"}
                </button>
                <button
                  type="button"
                  onClick={() => void leaveDemoAndRegister()}
                  className="rounded-md bg-white px-2.5 py-1 font-semibold text-slate-900 hover:bg-amber-100"
                >
                  Create your own workspace
                </button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
                aria-label="Open navigation"
              >
                <Menu className="h-4 w-4" />
              </button>

              <div className="relative w-52 sm:w-72">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={globalSearch}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                  placeholder="Search apps, people, vendors..."
                  aria-label="Search apps, people and vendors"
                  className="w-full rounded-xl border border-[#E2E8F0] bg-white/70 py-2 pr-3 pl-9 text-xs text-[#0F172A] placeholder:text-slate-400 focus:border-[#6366F1] focus:bg-white focus:ring-4 focus:ring-indigo-500/10 focus:outline-none"
                />
              </div>

              <select
                value={departmentValue}
                onChange={(e) => setSelectedDepartment(e.target.value)}
                aria-label="Filter by department"
                className="hidden rounded-xl border border-[#E2E8F0] bg-white/70 px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-[#6366F1] focus:outline-none sm:block"
              >
                {departments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept === "All" ? "All Departments" : dept}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2.5">
              <Link
                href="/renewals"
                className="hidden items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-800 transition hover:bg-amber-100 xl:flex"
              >
                <Bell className="h-3.5 w-3.5 text-amber-600" />
                <span>{totals.urgentRenewalsCount} renewals &le; 45d</span>
              </Link>

              <select
                value={activeRole}
                onChange={(e) => setActiveRole(e.target.value as UserRole)}
                disabled={!isOwner}
                aria-label="Your role in this workspace"
                title={isOwner ? "Switch the role you act as" : "Your role is set by the workspace owner"}
                className="rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 focus:border-[#6366F1] focus:outline-none disabled:cursor-not-allowed disabled:opacity-80"
              >
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>

              {isOwner && (
                <button
                  type="button"
                  onClick={handleReset}
                  title="Reload sample data"
                  aria-label="Reload sample data"
                  className="rounded-xl border border-[#E2E8F0] bg-white/70 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}

              {user && (
                <div className="flex items-center gap-2 border-l border-slate-200 pl-2.5">
                  <div className="bg-brand-gradient flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold text-white ring-2 ring-white">
                    {initials(user.name)}
                  </div>
                  <div className="hidden text-right sm:block">
                    <p className="text-xs font-semibold text-[#0F172A]">{user.name}</p>
                    <p className="text-[10px] text-slate-400">{activeTenant?.slug}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    title="Sign Out"
                    aria-label="Sign out"
                    className="rounded-xl border border-[#E2E8F0] bg-white/70 p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Subheader Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/60 px-4 py-2.5 sm:px-6">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-display text-sm font-bold text-[#0F172A]">{pageTitle}</span>
              <span className="text-slate-300">/</span>
              <span className="hidden items-center gap-1.5 text-slate-500 sm:flex">
                Last synced: <strong className="font-medium text-slate-700">{lastSyncedAt}</strong>
              </span>
              <span
                className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  liveStatus === "live" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                }`}
                title={liveStatus === "live" ? "Changes from your team appear instantly" : "Reconnecting to live updates…"}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    liveStatus === "live" ? "live-dot bg-emerald-500" : "animate-pulse bg-amber-500"
                  }`}
                />
                {liveStatus === "live" ? "Live" : "Reconnecting"}
              </span>
              {online.length > 0 && (
                <Link
                  href="/team"
                  className="flex items-center -space-x-1.5"
                  title={`Online now: ${online.map((o) => o.name).join(", ")}`}
                >
                  {online.slice(0, 4).map((o) => (
                    <span
                      key={o.userId}
                      className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-800 text-[8px] font-bold text-white ring-2 ring-white"
                    >
                      {initials(o.name)}
                    </span>
                  ))}
                  {online.length > 4 && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-200 text-[8px] font-bold text-slate-700 ring-2 ring-white">
                      +{online.length - 4}
                    </span>
                  )}
                </Link>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={syncTelemetry}
                disabled={isSyncing}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50/50 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-[#6366F1] ${isSyncing ? "animate-spin" : ""}`}
                />
                {isSyncing ? "Syncing Connectors..." : "Sync Live Telemetry"}
              </button>
              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                className="btn-primary px-3 py-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Subscription
              </button>
            </div>
          </div>
        </header>

        <main key={pathname} className="animate-fade-up flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>

      {isDemo && activeTenant && (
        <DemoGuide key={activeTenant.id} tenantId={activeTenant.id} open={guideOpen} onClose={closeGuide} />
      )}

      {/* Add Subscription Modal */}
      <AddSubscriptionModal open={addModalOpen} onClose={() => setAddModalOpen(false)} />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="animate-fade-up fixed right-5 bottom-5 z-50 flex max-w-sm items-center gap-2.5 rounded-2xl border border-white/10 bg-[#0B1022]/95 px-4 py-3 text-xs font-medium text-white shadow-2xl shadow-indigo-900/30 backdrop-blur"
        >
          {toast.tone === "error" ? (
            <CircleAlert className="h-4 w-4 shrink-0 text-rose-400" />
          ) : toast.tone === "warning" ? (
            <TriangleAlert className="h-4 w-4 shrink-0 text-amber-400" />
          ) : toast.tone === "info" ? (
            <Info className="h-4 w-4 shrink-0 text-sky-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <span className="flex-1">{toast.text}</span>
          <button
            type="button"
            onClick={dismissToast}
            className="text-slate-400 hover:text-white"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
