"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Mail, RotateCw } from "lucide-react";
import {
  AuthLayout,
  DeliveryNote,
  Field,
  FormError,
  OtpInput,
  PasswordInput,
  PasswordStrength,
  SubmitButton,
  useCountdown,
} from "@/components/AuthLayout";
import { useAuth } from "@/context/AuthContext";
import { ApiError, errorMessage } from "@/lib/api";
import type { OtpTicket } from "@/types/workspace";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function ForgotPasswordPage() {
  const router = useRouter();
  const { requestCode, resetPassword } = useAuth();

  const [email, setEmail] = useState("");
  const [ticket, setTicket] = useState<OtpTicket | null>(null);
  const [resendAt, setResendAt] = useState<number | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [loading, setLoading] = useState(false);
  const [codeKey, setCodeKey] = useState(0);

  const secondsLeft = useCountdown(resendAt);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError("");
    if (!EMAIL_RE.test(email.trim())) {
      setFieldError("Enter a valid email address, like name@company.com.");
      return;
    }
    setFieldError("");
    setLoading(true);
    try {
      const t = await requestCode(email.trim(), "reset");
      setTicket(t);
      setResendAt(Date.now() + t.resendInSec * 1000);
      setCode("");
      setCodeKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const reset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code from the email.");
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      return setError("Use at least 8 characters, with a letter and a number.");
    }
    if (password !== confirm) return setError("The two passwords don't match.");

    setLoading(true);
    try {
      await resetPassword(email.trim(), code, password);
      router.replace("/");
    } catch (err) {
      setError(errorMessage(err));
      if (err instanceof ApiError && (err.code === "expired" || err.code === "locked")) {
        setCode("");
        setCodeKey((k) => k + 1);
      }
      setLoading(false);
    }
  };

  const backToLogin = (
    <Link href="/login" className="inline-flex items-center gap-1.5 text-[13px] text-[#64748B] hover:text-[#0F172A]">
      <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
    </Link>
  );

  if (!ticket) {
    return (
      <AuthLayout
        title="Forgot your password?"
        subtitle="Enter the email you sign in with. If there's an account, we'll send a code to set a new password."
        footer={backToLogin}
      >
        <form onSubmit={send} className="space-y-4" noValidate>
          <Field label="Email address" icon={Mail} error={fieldError}>
            {(a) => (
              <input
                {...a}
                type="email"
                inputMode="email"
                autoComplete="email"
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="auth-input has-icon"
              />
            )}
          </Field>
          <FormError message={error} />
          <SubmitButton loading={loading}>
            Send reset code {!loading && <ArrowRight className="h-4 w-4" />}
          </SubmitButton>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Choose a new password."
      subtitle="Enter the code from the email, then pick a password you haven't used here before."
      footer={
        <button
          type="button"
          onClick={() => {
            setTicket(null);
            setError("");
          }}
          className="inline-flex items-center gap-1.5 text-[13px] text-[#64748B] hover:text-[#0F172A]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Use a different email
        </button>
      }
    >
      <form onSubmit={reset} className="space-y-5" noValidate>
        <DeliveryNote delivery={ticket.delivery} email={ticket.email} />

        <div>
          <p className="mb-1.5 text-[13px] font-medium text-[#0F172A]">Reset code</p>
          <OtpInput key={codeKey} value={code} onChange={setCode} disabled={loading} />
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={() => void send()}
              disabled={secondsLeft > 0 || loading}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-indigo-600 underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:text-[#94A3B8] disabled:no-underline"
            >
              <RotateCw className="h-3.5 w-3.5" />
              {secondsLeft > 0 ? `Resend in ${secondsLeft}s` : "Resend code"}
            </button>
          </div>
        </div>

        <Field label="New password">
          {(a) => (
            <div>
              <PasswordInput
                {...a}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
              />
              <PasswordStrength password={password} />
            </div>
          )}
        </Field>

        <Field label="Confirm new password" error={confirm && confirm !== password ? "The passwords don't match yet." : undefined}>
          {(a) => (
            <PasswordInput
              {...a}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Type it again"
            />
          )}
        </Field>

        <FormError message={error} />
        <SubmitButton loading={loading}>Save password and sign in</SubmitButton>
      </form>
    </AuthLayout>
  );
}
