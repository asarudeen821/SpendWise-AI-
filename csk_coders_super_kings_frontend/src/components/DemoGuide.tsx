"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, Compass, X } from "lucide-react";

/**
 * A short, self-paced tour of every module, shown only in demo workspaces.
 * Steps tick themselves off as the visitor opens each page.
 */

interface Step {
  href: string;
  title: string;
  hint: string;
}

const STEPS: Step[] = [
  { href: "/", title: "Executive Overview", hint: "Spend, waste, renewals and savings — the five questions on one screen." },
  { href: "/subscriptions", title: "Subscriptions", hint: "Open an app and reclaim an idle seat. Watch the totals change." },
  { href: "/people", title: "People & Access", hint: "See who holds licences they haven't used in 30+ days." },
  { href: "/optimizations", title: "AI Optimizations", hint: "Send a recommendation into the approval workflow." },
  { href: "/approvals", title: "Approvals", hint: "Switch your role (top right) to IT / App Owner, then Finance, to move a request along." },
  { href: "/renewals", title: "Renewals", hint: "Decide renew, renegotiate or cancel before notice deadlines." },
  { href: "/savings", title: "Savings Simulator", hint: "Drag the levers to model next year's savings." },
  { href: "/reports", title: "Reports", hint: "Department utilisation and a downloadable summary." },
  { href: "/team", title: "Team & Access", hint: "Your 4-person team, their roles, and who approves what." },
];

const isStepPath = (path: string) => STEPS.some((s) => s.href === path);

function storageKey(tenantId: string) {
  return `sw_demo_tour:${tenantId}`;
}

function readVisited(tenantId: string): string[] {
  try {
    const raw = window.sessionStorage.getItem(storageKey(tenantId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === "string") : [];
  } catch {
    return [];
  }
}

export function DemoGuide({ tenantId, open, onClose }: { tenantId: string; open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  // Mounted only after the session check on the client, so storage is available here.
  const [visited, setVisited] = useState<string[]>(() => {
    const saved = readVisited(tenantId);
    return isStepPath(pathname) && !saved.includes(pathname) ? [...saved, pathname] : saved;
  });

  // Record the page being viewed (adjusting state during render, React's recommended pattern).
  if (isStepPath(pathname) && !visited.includes(pathname)) {
    setVisited([...visited, pathname]);
  }

  useEffect(() => {
    try {
      window.sessionStorage.setItem(storageKey(tenantId), JSON.stringify(visited));
    } catch {
      // storage unavailable — the tour still works for this page view
    }
  }, [tenantId, visited]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const done = STEPS.filter((s) => visited.includes(s.href)).length;
  const pct = Math.round((done / STEPS.length) * 100);
  // Hints only for this page and the next unexplored one, to keep the panel small.
  const nextHref = STEPS.find((s) => !visited.includes(s.href))?.href;

  return (
    <aside
      aria-label="Demo guide"
      className="animate-fade-up fixed bottom-4 left-4 z-40 lg:left-[17rem] flex max-h-[calc(100vh-2rem)] w-[min(19rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/15"
    >
      <div className="border-b border-slate-100 px-4 pt-4 pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Compass className="h-3.5 w-3.5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">Demo guide</p>
              <p className="text-[11px] text-slate-500">
                {done === STEPS.length ? "You've seen every module." : `${done} of ${STEPS.length} modules explored`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close demo guide"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <ol className="flex-1 overflow-y-auto px-2 py-1.5">
        {STEPS.map((step, i) => {
          const seen = visited.includes(step.href);
          const here = pathname === step.href;
          const showHint = here || step.href === nextHref;
          return (
            <li key={step.href}>
              <Link
                href={step.href}
                aria-current={here ? "page" : undefined}
                className={`flex gap-2.5 rounded-lg px-2 py-1.5 transition ${here ? "bg-slate-100" : "hover:bg-slate-50"}`}
              >
                <span
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                    seen ? "bg-emerald-500 text-white" : "border border-slate-300 text-slate-500"
                  }`}
                >
                  {seen ? <Check className="h-3 w-3" /> : i + 1}
                </span>
                <span className="min-w-0">
                  <span className={`block text-[13px] font-semibold ${seen ? "text-slate-500" : "text-slate-900"}`}>
                    {step.title}
                  </span>
                  {showHint && (
                    <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                      {!here && <strong className="font-semibold text-indigo-600">Up next · </strong>}
                      {step.hint}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>

      <p className="border-t border-slate-100 px-4 py-2.5 text-[11px] leading-snug text-slate-500">
        Everything is live — open a second tab and watch changes sync.
      </p>
    </aside>
  );
}
