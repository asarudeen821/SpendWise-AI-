"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Crown, Loader2, MailPlus, ShieldCheck, Trash2, UserCog } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useSpendWise } from "@/context/SpendWiseContext";
import { api, errorMessage } from "@/lib/api";
import type { UserRole } from "@/types/spendwise";
import type { MemberSummary } from "@/types/workspace";

/** In approval-chain order: App Owner → Finance → Procurement. */
const ROLES: { role: UserRole; does: string }[] = [
  { role: "IT / App Owner", does: "First approval — confirms the seats can go" },
  { role: "Finance Controller", does: "Second approval — checks the budget impact" },
  { role: "Procurement Lead", does: "Final sign-off; owns renewals and vendors" },
  { role: "Executive", does: "Sees spend and savings; doesn't approve" },
];

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

export default function TeamPage() {
  const { user, isOwner, isDemo, activeTenant } = useAuth();
  const { online, showToast, activity } = useSpendWise();

  const [members, setMembers] = useState<MemberSummary[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserRole>("IT / App Owner");
  const [inviting, setInviting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ members: MemberSummary[] }>("/api/members");
      setMembers(data.members);
      setLoadError("");
    } catch (err) {
      setLoadError(errorMessage(err));
    }
  }, []);

  // Initial load, and refresh whenever the activity feed moves (someone joined, was invited, changed role…).
  const latestActivityId = activity[0]?.id;
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api<{ members: MemberSummary[] }>("/api/members");
        if (!cancelled) {
          setMembers(data.members);
          setLoadError("");
        }
      } catch (err) {
        if (!cancelled) setLoadError(errorMessage(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [latestActivityId, activeTenant?.id]);

  const onlineIds = useMemo(() => new Set(online.map((o) => o.userId)), [online]);

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setInviting(true);
    try {
      const data = await api<{ members: MemberSummary[] }>("/api/members", "POST", { email: email.trim(), role });
      setMembers(data.members);
      showToast(`Invite sent to ${email.trim()}.`, "success");
      setEmail("");
    } catch (err) {
      showToast(errorMessage(err), "error");
    } finally {
      setInviting(false);
    }
  };

  const changeRole = async (member: MemberSummary, next: UserRole) => {
    setBusyId(member.userId);
    try {
      const data = await api<{ members: MemberSummary[] }>(
        `/api/members/${encodeURIComponent(member.userId)}`,
        "PATCH",
        { role: next }
      );
      setMembers(data.members);
      showToast(`${member.name} is now ${next}.`, "info");
    } catch (err) {
      showToast(errorMessage(err), "error");
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (member: MemberSummary) => {
    if (!window.confirm(`Remove ${member.name} from ${activeTenant?.name}? They'll be signed out of this workspace.`)) return;
    setBusyId(member.userId);
    try {
      const data = await api<{ members: MemberSummary[] }>(
        `/api/members/${encodeURIComponent(member.userId)}`,
        "DELETE"
      );
      setMembers(data.members);
      showToast(`${member.name} was removed.`, "warning");
    } catch (err) {
      showToast(errorMessage(err), "error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Team &amp; Access</h1>
        <p className="mt-1 text-sm text-slate-500">
          Everyone in <strong className="text-slate-700">{activeTenant?.name}</strong>, what they can approve, and who&apos;s
          online right now.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="kt-card overflow-hidden lg:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Members {members && <span className="text-slate-400">· {members.length}</span>}
            </h2>
            <span className="flex items-center gap-1.5 text-xs text-emerald-700">
              <span className="live-dot h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {online.length} online
            </span>
          </div>

          {loadError && (
            <div className="flex items-center justify-between gap-3 px-5 py-4 text-sm text-rose-700">
              {loadError}
              <button type="button" onClick={() => void load()} className="text-xs font-semibold underline">
                Retry
              </button>
            </div>
          )}

          {!members && !loadError && (
            <div className="flex items-center gap-2 px-5 py-6 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading members…
            </div>
          )}

          <ul className="divide-y divide-slate-100">
            {members?.map((m) => {
              const isMe = m.userId === user?.id;
              const isOnline = onlineIds.has(m.userId);
              return (
                <li key={m.userId} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                  <div className="relative">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                      {initials(m.name)}
                    </span>
                    <span
                      className={`absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full ring-2 ring-white ${
                        isOnline ? "bg-emerald-500" : "bg-slate-300"
                      }`}
                      title={isOnline ? "Online now" : "Offline"}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                      {m.name}
                      {isMe && <span className="text-xs font-normal text-slate-400">(you)</span>}
                      {m.isOwner && <Crown className="h-3.5 w-3.5 text-amber-500" aria-label="Owner" />}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {isDemo ? `Demo teammate · ${m.role}` : m.email}
                      {!m.verified && <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">Invited</span>}
                    </p>
                  </div>

                  {isOwner ? (
                    <select
                      value={m.role}
                      disabled={busyId === m.userId}
                      onChange={(e) => void changeRole(m, e.target.value as UserRole)}
                      aria-label={`Role for ${m.name}`}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none"
                    >
                      {ROLES.map((r) => (
                        <option key={r.role} value={r.role}>
                          {r.role}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700">{m.role}</span>
                  )}

                  {isOwner && !m.isOwner && (
                    <button
                      type="button"
                      onClick={() => void remove(m)}
                      disabled={busyId === m.userId}
                      className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                      aria-label={`Remove ${m.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <div className="space-y-6 lg:col-span-4">
          {isOwner && isDemo ? (
            <div className="kt-card p-5 text-sm text-slate-600">
              <p className="flex items-center gap-2 font-semibold text-slate-900">
                <MailPlus className="h-4 w-4 text-indigo-500" /> Invites are off in the demo
              </p>
              <p className="mt-2 text-xs leading-relaxed">
                Try changing a teammate&apos;s role instead, or switch your own role in the header to act as Finance or IT
                and move approvals along. In your own workspace, invites go out by email.
              </p>
            </div>
          ) : isOwner ? (
            <form onSubmit={invite} className="kt-card space-y-3 p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <MailPlus className="h-4 w-4 text-indigo-500" /> Invite a teammate
              </h2>
              <p className="text-xs text-slate-500">
                They&apos;ll get an email and can sign in with a one-time code — no password needed.
              </p>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="colleague@company.com"
                aria-label="Teammate email"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10 focus:outline-none"
              />
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                aria-label="Role"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-400 focus:outline-none"
              >
                {ROLES.map((r) => (
                  <option key={r.role} value={r.role}>
                    {r.role}
                  </option>
                ))}
              </select>
              <button type="submit" disabled={inviting} className="btn-primary w-full justify-center px-4 py-2 text-sm disabled:opacity-60">
                {inviting ? <Loader2 className="h-4 w-4 animate-spin" /> : <MailPlus className="h-4 w-4" />}
                {inviting ? "Sending…" : "Send invite"}
              </button>
            </form>
          ) : (
            <div className="kt-card p-5 text-sm text-slate-600">
              <p className="flex items-center gap-2 font-semibold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-indigo-500" /> Your access
              </p>
              <p className="mt-2 text-xs">
                You&apos;re a <strong>{user?.role}</strong>. Only the workspace owner can invite people or change roles.
              </p>
            </div>
          )}

          <div className="kt-card p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <UserCog className="h-4 w-4 text-indigo-500" /> Who approves what
            </h2>
            <ol className="mt-3 space-y-3">
              {ROLES.map((r, i) => (
                <li key={r.role} className="flex gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-600">
                    {i + 1}
                  </span>
                  <div>
                    <p className="text-xs font-semibold text-slate-800">{r.role}</p>
                    <p className="text-[11px] text-slate-500">{r.does}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
