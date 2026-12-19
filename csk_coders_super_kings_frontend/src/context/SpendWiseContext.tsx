"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAuth } from "@/context/AuthContext";
import { api, ApiError, errorMessage } from "@/lib/api";
import { daysUntil } from "@/lib/insights";
import type {
  AddSubscriptionInput,
  ApprovalRequest,
  OptimizationRecommendation,
  RenewalDecision,
  RenewalItem,
  Subscription,
  UserRole,
} from "@/types/spendwise";
import type {
  ActivityItem,
  LiveEvent,
  MutationResponse,
  PresenceUser,
  Tone,
  WorkspaceSnapshot,
} from "@/types/workspace";

export interface ToastMessage {
  id: string;
  text: string;
  tone: Tone;
}

export type LiveStatus = "connecting" | "live" | "reconnecting" | "offline";

interface SpendWiseContextValue {
  /** True once this workspace's data has loaded from the server. */
  hydrated: boolean;
  loadError: string | null;
  reload: () => Promise<void>;

  subscriptions: Subscription[];
  recommendations: OptimizationRecommendation[];
  approvals: ApprovalRequest[];
  renewals: RenewalItem[];
  activity: ActivityItem[];
  sampleData: boolean;

  liveStatus: LiveStatus;
  online: PresenceUser[];

  activeRole: UserRole;
  setActiveRole: (role: UserRole) => void;
  globalSearch: string;
  setGlobalSearch: (q: string) => void;
  selectedDepartment: string;
  setSelectedDepartment: (dept: string) => void;
  lastSyncedAt: string;
  isSyncing: boolean;

  addModalOpen: boolean;
  setAddModalOpen: (open: boolean) => void;

  syncTelemetry: () => Promise<void>;
  addSubscription: (input: AddSubscriptionInput) => Promise<boolean>;
  reclaimSeat: (subscriptionId: string, userId: string) => Promise<void>;
  bulkReclaimWaste: (subscriptionId: string) => Promise<void>;
  routeForApproval: (recommendationId: string) => Promise<void>;
  dismissRecommendation: (recommendationId: string) => Promise<void>;
  advanceApproval: (approvalId: string, action: "approve" | "reject", note?: string) => Promise<void>;
  updateRenewalDecision: (renewalId: string, decision: RenewalDecision, negotiationNote?: string) => Promise<void>;
  resetDemoData: () => Promise<void>;
  clearWorkspace: () => Promise<void>;

  totals: {
    annualSpend: number;
    identifiedSavings: number;
    realizedSavings: number;
    totalSeats: number;
    activeSeats: number;
    utilizationPct: number;
    urgentRenewalsCount: number;
    openRecommendationsCount: number;
    pendingApprovalsCount: number;
    shadowItCount: number;
  };
  toast: ToastMessage | null;
  showToast: (text: string, tone?: Tone) => void;
  dismissToast: () => void;
}

const SpendWiseContext = createContext<SpendWiseContextValue | null>(null);

const EMPTY: never[] = [];

function formatSyncedAt(iso: string | null): string {
  if (!iso) return "Never";
  const date = new Date(iso);
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return `Today, ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
  return `${date.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

export function SpendWiseProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const tenantId = auth.activeTenant?.id ?? null;
  const userId = auth.user?.id ?? null;

  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<LiveStatus>("connecting");
  const [online, setOnline] = useState<PresenceUser[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [globalSearch, setGlobalSearch] = useState("");
  const [selectedDepartment, setSelectedDepartment] = useState("All");
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);

  // Filters belong to a workspace: start fresh after switching to another one.
  const [filtersTenant, setFiltersTenant] = useState(tenantId);
  if (filtersTenant !== tenantId) {
    setFiltersTenant(tenantId);
    setSelectedDepartment("All");
    setGlobalSearch("");
  }

  const inFlight = useRef(new Set<string>());
  const toastTimer = useRef<number | null>(null);
  const reloadTimer = useRef<number | null>(null);
  const userIdRef = useRef(userId);
  const refreshAuthRef = useRef(auth.refresh);

  useEffect(() => {
    userIdRef.current = userId;
    refreshAuthRef.current = auth.refresh;
  }, [userId, auth.refresh]);

  const showToast = useCallback((text: string, tone: Tone = "success") => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: `${Date.now()}`, text, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), tone === "error" ? 6000 : 4200);
  }, []);
  const dismissToast = useCallback(() => setToast(null), []);

  const reload = useCallback(async () => {
    try {
      const data = await api<WorkspaceSnapshot>("/api/workspace");
      setSnapshot(data);
      setLoadError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await refreshAuthRef.current().catch(() => false);
        return;
      }
      setLoadError(errorMessage(err));
    }
  }, []);

  /** Coalesces bursts of teammate updates into one refetch. */
  const scheduleReload = useCallback(() => {
    if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
    reloadTimer.current = window.setTimeout(() => void reload(), 250);
  }, [reload]);

  // Load the workspace whenever the signed-in tenant changes.
  useEffect(() => {
    if (!auth.isAuthenticated || !tenantId) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await api<WorkspaceSnapshot>("/api/workspace");
        if (!cancelled) {
          setSnapshot(data);
          setLoadError(null);
        }
      } catch (err) {
        if (!cancelled) setLoadError(errorMessage(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [auth.isAuthenticated, tenantId]);

  // Real-time channel: teammates' changes, presence and membership updates.
  useEffect(() => {
    if (!auth.isAuthenticated || !tenantId) return;
    const source = new EventSource("/api/events");
    let connectedOnce = false;

    const parse = <T,>(e: Event) => JSON.parse((e as MessageEvent<string>).data) as T;

    source.addEventListener("ready", (e) => {
      setLiveStatus("live");
      setOnline(parse<{ online: PresenceUser[] }>(e).online);
      // After a reconnect, catch up on anything we missed while offline.
      if (connectedOnce) scheduleReload();
      connectedOnce = true;
    });
    source.addEventListener("workspace", (e) => {
      const event = parse<Extract<LiveEvent, { type: "workspace" }>>(e);
      if (event.actorId !== userIdRef.current) {
        showToast(`${event.actorName} ${event.message}`, event.tone === "error" ? "warning" : event.tone);
      }
      // Always resync: the change may also come from this same person in another tab.
      scheduleReload();
    });
    source.addEventListener("presence", (e) => {
      setOnline(parse<Extract<LiveEvent, { type: "presence" }>>(e).online);
    });
    source.addEventListener("membership", (e) => {
      const event = parse<Extract<LiveEvent, { type: "membership" }>>(e);
      // Someone else changed or removed *my* membership: pick up the new role (or get signed out).
      if (event.userId === userIdRef.current && event.actorId !== userIdRef.current) {
        void refreshAuthRef.current().then((stillIn) => {
          if (stillIn) showToast("Your role in this workspace was updated.", "info");
        });
      }
    });
    source.onerror = () => setLiveStatus(source.readyState === EventSource.CLOSED ? "offline" : "reconnecting");

    return () => {
      source.close();
    };
  }, [auth.isAuthenticated, tenantId, scheduleReload, showToast]);

  /** Runs a server mutation once at a time per key, applies the returned snapshot and toasts the outcome. */
  const run = useCallback(
    async (key: string, request: () => Promise<MutationResponse>): Promise<boolean> => {
      if (inFlight.current.has(key)) return false;
      inFlight.current.add(key);
      try {
        const res = await request();
        setSnapshot(res.workspace);
        showToast(res.message, res.tone);
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await refreshAuthRef.current().catch(() => false);
        }
        showToast(errorMessage(err), "error");
        // Someone else may have changed the same record — resync.
        if (err instanceof ApiError && (err.status === 404 || err.status === 409)) scheduleReload();
        return false;
      } finally {
        inFlight.current.delete(key);
      }
    },
    [showToast, scheduleReload]
  );

  const syncTelemetry = useCallback(async () => {
    setIsSyncing(true);
    try {
      await run("sync", () => api<MutationResponse>("/api/workspace/sync", "POST"));
    } finally {
      setIsSyncing(false);
    }
  }, [run]);

  const addSubscription = useCallback(
    (input: AddSubscriptionInput) =>
      run("add-subscription", () => api<MutationResponse>("/api/subscriptions", "POST", input)),
    [run]
  );

  const reclaimSeat = useCallback(
    async (subscriptionId: string, licenseUserId: string) => {
      await run(`reclaim:${subscriptionId}:${licenseUserId}`, () =>
        api<MutationResponse>(`/api/subscriptions/${encodeURIComponent(subscriptionId)}/reclaim`, "POST", {
          userId: licenseUserId,
        })
      );
    },
    [run]
  );

  const bulkReclaimWaste = useCallback(
    async (subscriptionId: string) => {
      await run(`reclaim:${subscriptionId}`, () =>
        api<MutationResponse>(`/api/subscriptions/${encodeURIComponent(subscriptionId)}/reclaim`, "POST", {})
      );
    },
    [run]
  );

  const routeForApproval = useCallback(
    async (id: string) => {
      await run(`rec:${id}`, () =>
        api<MutationResponse>(`/api/recommendations/${encodeURIComponent(id)}`, "POST", { action: "route" })
      );
    },
    [run]
  );

  const dismissRecommendation = useCallback(
    async (id: string) => {
      await run(`rec:${id}`, () =>
        api<MutationResponse>(`/api/recommendations/${encodeURIComponent(id)}`, "POST", { action: "dismiss" })
      );
    },
    [run]
  );

  const advanceApproval = useCallback(
    async (id: string, action: "approve" | "reject", note?: string) => {
      await run(`apr:${id}`, () =>
        api<MutationResponse>(`/api/approvals/${encodeURIComponent(id)}`, "POST", { action, note })
      );
    },
    [run]
  );

  const updateRenewalDecision = useCallback(
    async (id: string, decision: RenewalDecision, negotiationNote?: string) => {
      await run(`ren:${id}`, () =>
        api<MutationResponse>(`/api/renewals/${encodeURIComponent(id)}`, "PATCH", { decision, negotiationNote })
      );
    },
    [run]
  );

  const resetDemoData = useCallback(async () => {
    await run("reset", () => api<MutationResponse>("/api/workspace/reset", "POST", { mode: "sample" }));
  }, [run]);

  const clearWorkspace = useCallback(async () => {
    await run("reset", () => api<MutationResponse>("/api/workspace/reset", "POST", { mode: "empty" }));
  }, [run]);

  const setActiveRole = useCallback(
    (role: UserRole) => {
      if (!userId) return;
      if (!auth.isOwner) {
        showToast("Only the workspace owner can change roles.", "error");
        return;
      }
      void (async () => {
        try {
          await api(`/api/members/${encodeURIComponent(userId)}`, "PATCH", { role });
          await auth.refresh();
          showToast(`You're now acting as ${role}.`, "info");
        } catch (err) {
          showToast(errorMessage(err), "error");
        }
      })();
    },
    [auth, userId, showToast]
  );

  // Only trust data that belongs to the tenant currently selected.
  const current = snapshot && snapshot.tenant.id === tenantId ? snapshot : null;
  const subscriptions = current?.subscriptions ?? EMPTY;
  const recommendations = current?.recommendations ?? EMPTY;
  const approvals = current?.approvals ?? EMPTY;
  const activity = current?.activity ?? EMPTY;
  const rawRenewals = current?.renewals ?? EMPTY;

  const renewals = useMemo(
    () =>
      rawRenewals
        .map((r) => ({ ...r, daysUntilRenewal: daysUntil(r.renewalDate) }))
        .sort((a, b) => a.daysUntilRenewal - b.daysUntilRenewal),
    [rawRenewals]
  );

  const totals = useMemo(() => {
    const annualSpend = subscriptions.reduce((sum, s) => sum + s.annualSpend, 0);
    const totalSeats = subscriptions.reduce((sum, s) => sum + s.purchasedSeats, 0);
    const activeSeats = subscriptions.reduce((sum, s) => sum + s.activeSeats, 0);
    return {
      annualSpend,
      totalSeats,
      activeSeats,
      utilizationPct: totalSeats > 0 ? Math.round((activeSeats / totalSeats) * 100) : 0,
      identifiedSavings: recommendations
        .filter((r) => r.status !== "Dismissed")
        .reduce((sum, r) => sum + r.estimatedAnnualSavings, 0),
      realizedSavings: approvals
        .filter((a) => a.stage === "Approved")
        .reduce((sum, a) => sum + a.annualSavings, 0),
      urgentRenewalsCount: renewals.filter((r) => r.daysUntilRenewal >= 0 && r.daysUntilRenewal <= 45).length,
      openRecommendationsCount: recommendations.filter((r) => r.status === "Open").length,
      pendingApprovalsCount: approvals.filter((a) => a.stage !== "Approved" && a.stage !== "Rejected").length,
      shadowItCount: subscriptions.filter((s) => s.isShadowIt).length,
    };
  }, [subscriptions, recommendations, approvals, renewals]);

  const value: SpendWiseContextValue = {
    hydrated: Boolean(current),
    loadError,
    reload,
    subscriptions,
    recommendations,
    approvals,
    renewals,
    activity,
    sampleData: current?.tenant.sampleData ?? false,
    liveStatus,
    online,
    activeRole: auth.user?.role ?? "Procurement Lead",
    setActiveRole,
    globalSearch,
    setGlobalSearch,
    selectedDepartment,
    setSelectedDepartment,
    lastSyncedAt: current ? formatSyncedAt(current.tenant.lastSyncedAt) : "—",
    isSyncing,
    addModalOpen,
    setAddModalOpen,
    syncTelemetry,
    addSubscription,
    reclaimSeat,
    bulkReclaimWaste,
    routeForApproval,
    dismissRecommendation,
    advanceApproval,
    updateRenewalDecision,
    resetDemoData,
    clearWorkspace,
    totals,
    toast,
    showToast,
    dismissToast,
  };

  return <SpendWiseContext.Provider value={value}>{children}</SpendWiseContext.Provider>;
}

export function useSpendWise() {
  const ctx = useContext(SpendWiseContext);
  if (!ctx) throw new Error("useSpendWise must be used inside SpendWiseProvider");
  return ctx;
}
