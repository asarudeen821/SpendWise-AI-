"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, RotateCw } from "lucide-react";
import { AuthLayout, DeliveryNote, FormError, OtpInput, useCountdown } from "@/components/AuthLayout";
import { useAuth } from "@/context/AuthContext";
import { ApiError, errorMessage } from "@/lib/api";

export default function VerifyOtpPage() {
  const router = useRouter();
  const { hydrated, pendingVerification, verifyCode, requestCode, clearPending } = useAuth();

  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [invalid, setInvalid] = useState(0);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);

  const secondsLeft = useCountdown(pendingVerification?.resendAt ?? null);

  const verify = async (value: string) => {
    if (verifying) return;
    setError("");
    setInfo("");
    setVerifying(true);
    try {
      await verifyCode(value);
      router.replace("/");
    } catch (err) {
      setError(errorMessage(err));
      setInvalid((n) => n + 1);
      // Expired / locked codes can't be retried — clear the boxes.
      if (err instanceof ApiError && (err.code === "expired" || err.code === "locked")) setCode("");
      setVerifying(false);
    }
  };

  const resend = async () => {
    if (!pendingVerification || secondsLeft > 0 || resending) return;
    setError("");
    setInfo("");
    setResending(true);
    try {
      await requestCode(pendingVerification.email, pendingVerification.purpose);
      setCode("");
      setInfo("A new code is on its way. The previous one no longer works.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setResending(false);
    }
  };

  const startOver = () => {
    const back = pendingVerification?.purpose === "register" ? "/register" : "/login";
    clearPending();
    router.push(back);
  };

  if (hydrated && !pendingVerification) {
    return (
      <AuthLayout title="Nothing to confirm." subtitle="This page is for entering a code we emailed you. Start by signing in.">
        <Link href="/login" className="btn-ink w-full">
          Go to sign in
        </Link>
      </AuthLayout>
    );
  }

  const isRegister = pendingVerification?.purpose === "register";
  const submitDisabled = verifying || !/^\d{6}$/.test(code);

  return (
    <AuthLayout
      title="Check your inbox."
      subtitle={
        isRegister
          ? "Enter the 6-digit code to confirm your email and open your new workspace."
          : "Enter the 6-digit code we just sent to finish signing in."
      }
      footer={
        <button type="button" onClick={startOver} className="inline-flex items-center gap-1.5 text-[13px] text-[#64748B] hover:text-[#0F172A]">
          <ArrowLeft className="h-3.5 w-3.5" />
          Use a different email
        </button>
      }
    >
      {pendingVerification ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!submitDisabled) void verify(code);
          }}
          className="space-y-5"
        >
          <DeliveryNote delivery={pendingVerification.delivery} email={pendingVerification.email} />

          <OtpInput
            key={invalid}
            value={code}
            onChange={(v) => {
              setCode(v);
              if (error) setError("");
            }}
            onComplete={(v) => void verify(v)}
            disabled={verifying}
            invalid={invalid > 0 && Boolean(error)}
          />

          <FormError message={error} />
          {info && <p className="text-[13px] text-[#059669]">{info}</p>}

          <button type="submit" disabled={submitDisabled} className="btn-ink w-full">
            {verifying && <Loader2 className="h-4 w-4 animate-spin" />}
            {verifying ? "Checking…" : isRegister ? "Confirm and continue" : "Sign in"}
          </button>

          <div className="flex items-center justify-between text-[13px]">
            <span className="text-[#64748B]">Codes expire after 10 minutes.</span>
            <button
              type="button"
              onClick={() => void resend()}
              disabled={secondsLeft > 0 || resending}
              className="inline-flex items-center gap-1.5 font-medium text-indigo-600 underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:text-[#94A3B8] disabled:no-underline"
            >
              <RotateCw className={`h-3.5 w-3.5 ${resending ? "animate-spin" : ""}`} />
              {secondsLeft > 0 ? `Resend in ${secondsLeft}s` : "Resend code"}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex items-center gap-2 text-sm text-[#64748B]">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      )}
    </AuthLayout>
  );
}
