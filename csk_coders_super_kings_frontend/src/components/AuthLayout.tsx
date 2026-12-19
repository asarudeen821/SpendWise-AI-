"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  MailCheck,
  ShieldCheck,
  Sparkles,
  UsersRound,
  Workflow,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { PILOT_TREND_DATA } from "@/data/mockData";

/* ------------------------------------------------------------------ */
/* Brand                                                                */
/* ------------------------------------------------------------------ */

function Mark({ tone = "dark" }: { tone?: "dark" | "light" }) {
  return (
    <Link href="/login" className="inline-flex items-center gap-2.5" aria-label="SpendWise AI — sign in">
      <span className="bg-brand-gradient flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-lg shadow-indigo-500/30">
        <Sparkles className="h-4 w-4" />
      </span>
      <span className={`font-display text-[15px] font-bold tracking-tight ${tone === "dark" ? "text-slate-900" : "text-white"}`}>
        SpendWise <span className="text-gradient">AI</span>
      </span>
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* Product panel (right side, large screens)                            */
/* ------------------------------------------------------------------ */

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

/** Monthly run-rate of the sample workspace as idle seats are reclaimed (one series, from zero). */
function SpendBars() {
  const max = Math.max(...PILOT_TREND_DATA.map((p) => p.optimizedSpend));
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <p className="text-[11px] font-medium text-slate-400">Monthly SaaS run-rate</p>
        <p className="text-[11px] font-semibold text-emerald-300 tabular-nums">
          −{Math.round((1 - PILOT_TREND_DATA.at(-1)!.optimizedSpend / PILOT_TREND_DATA[0].optimizedSpend) * 100)}% in 6 months
        </p>
      </div>
      <div className="mt-3 flex h-28 items-end gap-2 border-b border-white/10" aria-hidden>
        {PILOT_TREND_DATA.map((p, i) => {
          const projected = p.month.includes("Proj");
          return (
            <div key={p.month} className="flex h-full flex-1 flex-col justify-end">
              <div
                className={`auth-bar w-full rounded-t ${projected ? "bg-indigo-400/45" : "bg-indigo-400"}`}
                style={{ height: `${(p.optimizedSpend / max) * 100}%`, animationDelay: `${150 + i * 70}ms` }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-2" aria-hidden>
        {PILOT_TREND_DATA.map((p) => (
          <span key={p.month} className="flex-1 text-center text-[10px] text-slate-500">
            {p.month.split(" ")[0]}
            {p.month.includes("Proj") ? "*" : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

const HIGHLIGHTS = [
  { icon: UsersRound, text: "Finds idle, departed and duplicate licences" },
  { icon: CalendarClock, text: "Flags renewals before the notice period ends" },
  { icon: Workflow, text: "Routes savings through IT, Finance and Procurement" },
];

function ProductPanel() {
  return (
    <aside className="auth-aurora relative hidden overflow-hidden text-white lg:flex lg:w-[52%] lg:flex-col xl:w-[55%]">
      <div className="auth-aurora-grid pointer-events-none absolute inset-0" aria-hidden />

      <div className="relative flex flex-1 flex-col justify-center px-12 py-14 xl:px-20">
        <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-medium text-slate-300 backdrop-blur">
          <span className="live-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />
          SaaS spend intelligence
        </span>
        <h2 className="font-display mt-5 max-w-lg text-[2.35rem] leading-[1.1] font-bold tracking-tight">
          Know every app you pay for.{" "}
          <span className="bg-linear-to-r from-indigo-300 via-violet-300 to-cyan-200 bg-clip-text text-transparent">
            Cut what nobody uses.
          </span>
        </h2>
        <p className="mt-4 max-w-md text-[15px] leading-relaxed text-slate-400">
          One live view of subscriptions, seats and renewals — built for Procurement, Finance and IT to act on together.
        </p>

        {/* Product preview */}
        <div className="relative mt-10 max-w-xl pr-10 pb-10" aria-label="Preview of the SpendWise overview">
          <div className="rounded-2xl border border-white/10 bg-white/6 p-5 shadow-2xl shadow-black/40 backdrop-blur-md">
            {/* Header kept to the left: the renewal card floats over the top-right corner. */}
            <div>
              <p className="text-[13px] font-semibold text-white">Executive overview</p>
              <p className="mt-0.5 text-[11px] text-slate-400">Northwind Labs · sample workspace</p>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/10 bg-white/4 p-3">
                <p className="text-[11px] text-slate-400">Annual SaaS spend</p>
                <p className="font-display mt-1 text-xl font-bold tabular-nums">{usd(796800)}</p>
                <p className="mt-0.5 text-[10px] text-slate-500">10 apps · 2,180 seats</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/4 p-3">
                <p className="text-[11px] text-slate-400">Savings identified</p>
                <p className="font-display mt-1 text-xl font-bold text-emerald-300 tabular-nums">{usd(126312)}</p>
                <p className="mt-0.5 text-[10px] text-slate-500">16% of spend · per year</p>
              </div>
            </div>
            <div className="mt-4 rounded-xl border border-white/10 bg-white/4 p-3">
              <SpendBars />
              <p className="mt-2 text-[10px] text-slate-500">* projected</p>
            </div>
          </div>

          {/* Floating signals */}
          <div className="auth-float absolute -top-6 right-0 w-64 rounded-xl border border-white/10 bg-[#121a33]/90 p-3 shadow-xl shadow-black/40 backdrop-blur">
            <div className="flex gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-400/15 text-amber-300">
                <BellRing className="h-4 w-4" />
              </span>
              <div>
                <p className="text-[12px] font-semibold text-white">Renewal in 17 days</p>
                <p className="text-[11px] leading-snug text-slate-400">Salesforce Enterprise · notice period closing</p>
              </div>
            </div>
          </div>
          <div className="auth-float-slow absolute bottom-0 left-6 w-60 rounded-xl border border-white/10 bg-[#121a33]/90 p-3 shadow-xl shadow-black/40 backdrop-blur">
            <div className="flex gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-400/15 text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
              </span>
              <div>
                <p className="text-[12px] font-semibold text-white">Seat reclaimed</p>
                <p className="text-[11px] leading-snug text-slate-400">
                  Salesforce · <span className="text-emerald-300">+$1,800/yr</span>
                </p>
              </div>
            </div>
          </div>
        </div>

        <ul className="mt-10 grid max-w-xl gap-3 sm:grid-cols-3">
          {HIGHLIGHTS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex gap-2.5 text-[12px] leading-snug text-slate-300">
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
              {text}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Layout                                                               */
/* ------------------------------------------------------------------ */

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  redirectIfSignedIn = true,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  redirectIfSignedIn?: boolean;
}) {
  const router = useRouter();
  const { hydrated, isAuthenticated } = useAuth();

  useEffect(() => {
    if (redirectIfSignedIn && hydrated && isAuthenticated) router.replace("/");
  }, [redirectIfSignedIn, hydrated, isAuthenticated, router]);

  return (
    <div className="flex min-h-screen bg-white">
      <main className="relative flex flex-1 flex-col px-6 py-7 sm:px-10">
        <div className="auth-canvas pointer-events-none absolute inset-0" aria-hidden />
        <div className="relative">
          <Mark />
        </div>
        <div className="relative flex flex-1 items-center">
          <div className="animate-fade-up mx-auto w-full max-w-[400px] py-10">
            <h1 className="font-display text-[1.75rem] leading-tight font-bold tracking-tight text-slate-900">{title}</h1>
            {subtitle && <p className="mt-2 text-sm leading-relaxed text-slate-500">{subtitle}</p>}
            <div className="mt-8">{children}</div>
            {footer && <div className="mt-8 text-center text-sm text-slate-500">{footer}</div>}
          </div>
        </div>
        <p className="relative flex items-center justify-center gap-1.5 text-[11px] text-slate-400 sm:justify-start">
          <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
          Protected by one-time email codes and secure, encrypted sessions.
        </p>
      </main>
      <ProductPanel />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Form building blocks                                                 */
/* ------------------------------------------------------------------ */

export function Field({
  label,
  hint,
  error,
  aside,
  icon: Icon,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  error?: string;
  aside?: React.ReactNode;
  /** Optional leading icon; give the input the `auth-input has-icon` classes. */
  icon?: React.ComponentType<{ className?: string }>;
  children: (props: { id: string; "aria-invalid": boolean; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const control = children({ id, "aria-invalid": Boolean(error), "aria-describedby": describedBy });
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-medium text-slate-700">
          {label}
        </label>
        {aside}
      </div>
      {Icon ? (
        <div className="relative">
          <Icon className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          {control}
        </div>
      ) : (
        control
      )}
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-xs text-rose-600">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-slate-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function PasswordInput({
  withIcon = true,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & { id: string; withIcon?: boolean }) {
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const checkCaps = (e: React.KeyboardEvent<HTMLInputElement>) =>
    setCapsLock(e.getModifierState?.("CapsLock") ?? false);

  return (
    <div>
      <div className="relative">
        {withIcon && (
          <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
        )}
        <input
          {...props}
          type={visible ? "text" : "password"}
          className={`auth-input pr-11 ${withIcon ? "has-icon" : ""}`}
          onKeyDown={(e) => {
            checkCaps(e);
            props.onKeyDown?.(e);
          }}
          onKeyUp={checkCaps}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          aria-label={visible ? "Hide password" : "Show password"}
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {capsLock && <p className="mt-1.5 text-xs text-amber-700">Caps Lock is on.</p>}
    </div>
  );
}

const STRENGTH = [
  { label: "Too short", color: "#cbd5e1" },
  { label: "Weak", color: "#e11d48" },
  { label: "Okay", color: "#d97706" },
  { label: "Good", color: "#0891b2" },
  { label: "Strong", color: "#059669" },
];

export function passwordScore(pw: string): number {
  if (pw.length < 8) return 0;
  let score = 1;
  if (/[A-Za-z]/.test(pw) && /\d/.test(pw)) score++;
  if (pw.length >= 12) score++;
  if (/[^A-Za-z0-9]/.test(pw) || (/[a-z]/.test(pw) && /[A-Z]/.test(pw))) score++;
  return Math.min(score, 4);
}

export function PasswordStrength({ password }: { password: string }) {
  if (!password) return null;
  const score = passwordScore(password);
  const s = STRENGTH[score];
  return (
    <div className="mt-2 flex items-center gap-3" aria-live="polite">
      <div className="flex flex-1 gap-1">
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className="h-1 flex-1 rounded-full transition-colors"
            style={{ backgroundColor: i <= score ? s.color : "#e2e8f0" }}
          />
        ))}
      </div>
      <span className="w-16 text-right text-[11px] font-medium text-slate-600">{s.label}</span>
    </div>
  );
}

export function SubmitButton({
  loading,
  children,
  disabled,
}: {
  loading: boolean;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button type="submit" disabled={loading || disabled} aria-busy={loading} className="btn-ink w-full">
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function FormError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[13px] text-rose-800">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

/** Explains where the code went — important while SMTP is not set up yet. */
export function DeliveryNote({ delivery, email }: { delivery: "email" | "console"; email: string }) {
  if (delivery === "email") {
    return (
      <p className="flex items-start gap-2 text-[13px] text-slate-600">
        <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
        <span>
          Sent to <strong className="font-semibold text-slate-900">{email}</strong>. It can take a minute — check
          spam if you don&apos;t see it.
        </span>
      </p>
    );
  }
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-[13px] leading-relaxed text-amber-900">
      <strong className="font-semibold">Email isn&apos;t set up on this server yet.</strong> The code for{" "}
      <strong className="font-semibold">{email}</strong> was printed in the terminal running{" "}
      <code className="rounded bg-white/80 px-1 font-mono text-[12px]">npm run dev</code>. Add SMTP settings to{" "}
      <code className="rounded bg-white/80 px-1 font-mono text-[12px]">.env.local</code> to send real emails.
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* One-time code boxes                                                  */
/* ------------------------------------------------------------------ */

export function OtpInput({
  value,
  onChange,
  onComplete,
  disabled,
  invalid,
}: {
  value: string;
  onChange: (next: string) => void;
  onComplete?: (code: string) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  // Blank boxes are stored as spaces so every digit keeps its position.
  const digits = Array.from({ length: 6 }, (_, i) => (value[i] && value[i] !== " " ? value[i] : ""));

  useEffect(() => {
    refs.current[0]?.focus();
  }, []);

  const commit = (next: string[]) => {
    const joined = next.map((c) => c || " ").join("").replace(/\s+$/, "");
    onChange(joined);
    if (/^\d{6}$/.test(joined)) onComplete?.(joined);
  };

  const setAt = (index: number, char: string) => {
    const next = digits.slice();
    next[index] = char;
    commit(next);
  };

  const fill = (raw: string, start: number) => {
    const clean = raw.replace(/\D/g, "");
    if (!clean) return;
    const next = digits.slice();
    for (let i = 0; i < clean.length && start + i < 6; i++) next[start + i] = clean[i];
    refs.current[Math.min(5, start + clean.length)]?.focus();
    commit(next);
  };

  return (
    <div className={`flex justify-between gap-2 ${invalid ? "otp-shake" : ""}`} role="group" aria-label="6-digit code">
      {digits.map((d, i) => (
        <React.Fragment key={i}>
          {i === 3 && <span className="self-center text-slate-300" aria-hidden>–</span>}
          <input
            ref={(el) => {
              refs.current[i] = el;
            }}
            value={d}
            disabled={disabled}
            inputMode="numeric"
            autoComplete={i === 0 ? "one-time-code" : "off"}
            aria-label={`Digit ${i + 1}`}
            aria-invalid={invalid}
            maxLength={6}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, "");
              if (v.length > 1) return fill(v, i);
              setAt(i, v);
              if (v && i < 5) refs.current[i + 1]?.focus();
            }}
            onKeyDown={(e) => {
              if (e.key === "Backspace" && !digits[i] && i > 0) {
                e.preventDefault();
                setAt(i - 1, "");
                refs.current[i - 1]?.focus();
              } else if (e.key === "ArrowLeft" && i > 0) {
                refs.current[i - 1]?.focus();
              } else if (e.key === "ArrowRight" && i < 5) {
                refs.current[i + 1]?.focus();
              }
            }}
            onPaste={(e) => {
              e.preventDefault();
              fill(e.clipboardData.getData("text"), i);
            }}
            onFocus={(e) => e.target.select()}
            className={`h-14 w-full min-w-0 rounded-xl border bg-white text-center font-mono text-2xl font-semibold text-slate-900 shadow-sm transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-none disabled:opacity-60 ${
              invalid ? "border-rose-500" : d ? "border-indigo-300" : "border-slate-200"
            }`}
          />
        </React.Fragment>
      ))}
    </div>
  );
}

/** Seconds left until `targetMs`, ticking once per second. */
export function useCountdown(targetMs: number | null): number {
  // The clock is only read in the browser, never while pages are pre-rendered.
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!targetMs) return;
    const tick = () => setNow(Date.now());
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [targetMs]);
  if (!targetMs || now === 0) return 0;
  return Math.max(0, Math.ceil((targetMs - now) / 1000));
}
