"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Compass, KeyRound, Loader2, Mail } from "lucide-react";
import { AuthLayout, Field, FormError, PasswordInput, SubmitButton } from "@/components/AuthLayout";
import { useAuth } from "@/context/AuthContext";
import { api, errorMessage } from "@/lib/api";

type Method = "password" | "code";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const METHODS = [
  { id: "password", label: "Password", icon: KeyRound },
  { id: "code", label: "Email code", icon: Mail },
] as const;

export default function LoginPage() {
  const router = useRouter();
  const { loginWithPassword, requestCode, startDemo } = useAuth();

  const [method, setMethod] = useState<Method>("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // "Explore the demo": shown only when the server has it switched on.
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api<{ enabled: boolean }>("/api/auth/demo");
        if (!cancelled) setDemoEnabled(res.enabled);
      } catch {
        // No demo offer if the check fails — normal sign-in still works.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const busy = loading || demoLoading;

  const openDemo = async () => {
    if (busy) return;
    setDemoError("");
    setDemoLoading(true);
    try {
      await startDemo();
      router.replace("/");
    } catch (err) {
      setDemoError(errorMessage(err));
      setDemoLoading(false);
    }
  };

  const validEmail = () => {
    if (!EMAIL_RE.test(email.trim())) {
      setEmailError("Enter a valid email address, like name@company.com.");
      return false;
    }
    setEmailError("");
    return true;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    if (!validEmail()) return;
    if (method === "password" && !password) {
      setError("Enter your password, or switch to an email code.");
      return;
    }

    setLoading(true);
    try {
      if (method === "password") {
        const { needsCode } = await loginWithPassword(email.trim(), password);
        router.replace(needsCode ? "/verify-otp" : "/");
      } else {
        await requestCode(email.trim(), "login");
        router.push("/verify-otp");
      }
    } catch (err) {
      setError(errorMessage(err));
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in to SpendWise"
      subtitle="Welcome back. See what your company pays for — and what it doesn't need."
      footer={
        <>
          Don&apos;t have an account?{" "}
          <Link href="/register" className="font-semibold text-indigo-600 hover:text-indigo-700 hover:underline">
            Create a workspace
          </Link>
        </>
      }
    >
      {/* Sign-in method */}
      <div
        className="mb-6 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1"
        role="tablist"
        aria-label="Sign-in method"
      >
        {METHODS.map((m) => {
          const active = method === m.id;
          const Icon = m.icon;
          return (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setMethod(m.id);
                setError("");
              }}
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium transition ${
                active
                  ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/5"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? "text-indigo-600" : ""}`} />
              {m.label}
            </button>
          );
        })}
      </div>

      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field
          label={method === "password" ? "Work email" : "Email address"}
          icon={Mail}
          error={emailError}
          hint={method === "code" ? "Gmail, Outlook or your company address — we'll email you a 6-digit code." : undefined}
        >
          {(a) => (
            <input
              {...a}
              type="email"
              autoComplete="email"
              inputMode="email"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => email && validEmail()}
              placeholder="you@company.com"
              className="auth-input has-icon"
            />
          )}
        </Field>

        {method === "password" && (
          <Field
            label="Password"
            aside={
              <Link href="/forgot-password" className="text-xs font-medium text-indigo-600 hover:text-indigo-700 hover:underline">
                Forgot password?
              </Link>
            }
          >
            {(a) => (
              <PasswordInput
                {...a}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
              />
            )}
          </Field>
        )}

        <FormError message={error} />

        <SubmitButton loading={loading} disabled={demoLoading}>
          {method === "password" ? "Sign in" : "Email me a code"}
          {!loading && <ArrowRight className="h-4 w-4" />}
        </SubmitButton>

        {method === "code" && (
          <p className="text-center text-xs leading-relaxed text-slate-500">
            New here? Signing in with a code creates your account and a sample workspace to explore.
          </p>
        )}
      </form>

      {demoEnabled && (
        <div className="mt-6">
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />
            or
            <span className="h-px flex-1 bg-slate-200" />
          </div>

          <button
            type="button"
            onClick={() => void openDemo()}
            disabled={busy}
            aria-busy={demoLoading}
            className="group mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-wait disabled:opacity-70"
          >
            {demoLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            ) : (
              <Compass className="h-4 w-4 text-indigo-600" />
            )}
            {demoLoading ? "Preparing your demo workspace…" : "Explore the live demo"}
            {!demoLoading && (
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                No sign-up
              </span>
            )}
          </button>
          <p className="mt-2 text-center text-xs text-slate-500">
            A private sample company with a team and live approvals. Deleted when you sign out.
          </p>
          {demoError && (
            <div className="mt-3">
              <FormError message={demoError} />
            </div>
          )}
        </div>
      )}
    </AuthLayout>
  );
}
