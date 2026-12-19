"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { UserRole } from "@/types/spendwise";
import type {
  LoginResponse,
  MeResponse,
  SignedOutResponse,
  OtpPurpose,
  OtpTicket,
  SessionUser,
  TenantSummary,
} from "@/types/workspace";

export type TenantWorkspace = TenantSummary;

export interface AuthUser extends SessionUser {
  role: UserRole;
}

/** The code we're waiting for; kept in sessionStorage so a refresh doesn't lose it. */
export interface PendingVerification {
  email: string;
  purpose: Exclude<OtpPurpose, "reset">;
  delivery: OtpTicket["delivery"];
  /** Epoch ms after which "Resend" is allowed. */
  resendAt: number;
}

interface AuthContextValue {
  hydrated: boolean;
  isAuthenticated: boolean;
  user: AuthUser | null;
  isOwner: boolean;
  /** Signed in to a throwaway demo workspace. */
  isDemo: boolean;
  activeTenant: TenantWorkspace | null;
  tenants: TenantWorkspace[];
  pendingVerification: PendingVerification | null;

  refresh: () => Promise<boolean>;
  loginWithPassword: (email: string, password: string) => Promise<{ needsCode: boolean }>;
  requestCode: (email: string, purpose: OtpPurpose) => Promise<OtpTicket>;
  verifyCode: (code: string) => Promise<void>;
  register: (input: { name: string; email: string; company: string; password: string }) => Promise<void>;
  resetPassword: (email: string, code: string, password: string) => Promise<void>;
  startDemo: () => Promise<void>;
  switchTenant: (tenantId: string) => Promise<void>;
  logout: () => Promise<void>;
  clearPending: () => void;
}

const PENDING_KEY = "sw_pending_verification";
const AuthContext = createContext<AuthContextValue | null>(null);

function toPending(ticket: OtpTicket): PendingVerification | null {
  if (ticket.purpose === "reset") return null;
  return {
    email: ticket.email,
    purpose: ticket.purpose,
    delivery: ticket.delivery,
    resendAt: Date.now() + ticket.resendInSec * 1000,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [pendingVerification, setPendingState] = useState<PendingVerification | null>(null);

  const setPending = useCallback((value: PendingVerification | null) => {
    setPendingState(value);
    try {
      if (value) window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(value));
      else window.sessionStorage.removeItem(PENDING_KEY);
    } catch {
      // storage unavailable (private mode) — state still works for this page
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await api<MeResponse | SignedOutResponse>("/api/auth/me");
      if (!data.authenticated) {
        setMe(null);
        return false;
      }
      setMe(data);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setMe(null);
        return false;
      }
      throw err;
    }
  }, []);

  // Restore session + any in-progress verification on first load.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let restored: PendingVerification | null = null;
      try {
        const raw = window.sessionStorage.getItem(PENDING_KEY);
        if (raw) restored = JSON.parse(raw) as PendingVerification;
      } catch {
        // ignore corrupted storage
      }
      try {
        await refresh();
      } catch {
        if (!cancelled) setMe(null);
      }
      if (cancelled) return;
      if (restored) setPendingState(restored);
      setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const loginWithPassword = useCallback(
    async (email: string, password: string) => {
      const res = await api<LoginResponse>("/api/auth/login", "POST", { email, password });
      if (res.verify) {
        setPending(toPending(res.verify));
        return { needsCode: true };
      }
      setPending(null);
      await refresh();
      return { needsCode: false };
    },
    [refresh, setPending]
  );

  const requestCode = useCallback(
    async (email: string, purpose: OtpPurpose) => {
      const ticket = await api<OtpTicket>("/api/auth/otp/request", "POST", { email, purpose });
      const pending = toPending(ticket);
      if (pending) setPending(pending);
      return ticket;
    },
    [setPending]
  );

  const verifyCode = useCallback(
    async (code: string) => {
      if (!pendingVerification) throw new ApiError("Start again by entering your email.", 400);
      await api("/api/auth/otp/verify", "POST", {
        email: pendingVerification.email,
        purpose: pendingVerification.purpose,
        code,
      });
      setPending(null);
      await refresh();
    },
    [pendingVerification, refresh, setPending]
  );

  const register = useCallback(
    async (input: { name: string; email: string; company: string; password: string }) => {
      const ticket = await api<OtpTicket>("/api/auth/register", "POST", input);
      setPending(toPending(ticket));
    },
    [setPending]
  );

  const resetPassword = useCallback(
    async (email: string, code: string, password: string) => {
      await api("/api/auth/password/reset", "POST", { email, code, password });
      await refresh();
    },
    [refresh]
  );

  const startDemo = useCallback(async () => {
    await api("/api/auth/demo", "POST");
    setPending(null);
    await refresh();
  }, [refresh, setPending]);

  const switchTenant = useCallback(
    async (tenantId: string) => {
      await api("/api/auth/switch-tenant", "POST", { tenantId });
      await refresh();
    },
    [refresh]
  );

  const logout = useCallback(async () => {
    try {
      await api("/api/auth/logout", "POST");
    } finally {
      setMe(null);
      setPending(null);
    }
  }, [setPending]);

  const value = useMemo<AuthContextValue>(
    () => ({
      hydrated,
      isAuthenticated: Boolean(me),
      user: me ? { ...me.user, role: me.role } : null,
      isOwner: me?.isOwner ?? false,
      isDemo: me?.tenant.isDemo ?? false,
      activeTenant: me?.tenant ?? null,
      tenants: me?.tenants ?? [],
      pendingVerification,
      refresh,
      loginWithPassword,
      requestCode,
      verifyCode,
      register,
      resetPassword,
      startDemo,
      switchTenant,
      logout,
      clearPending: () => setPending(null),
    }),
    [
      hydrated,
      me,
      pendingVerification,
      refresh,
      loginWithPassword,
      requestCode,
      verifyCode,
      register,
      resetPassword,
      startDemo,
      switchTenant,
      logout,
      setPending,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
