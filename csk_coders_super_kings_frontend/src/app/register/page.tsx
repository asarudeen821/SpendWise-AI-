"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Building2, Check, Mail, UserRound } from "lucide-react";
import {
  AuthLayout,
  Field,
  FormError,
  PasswordInput,
  PasswordStrength,
  SubmitButton,
} from "@/components/AuthLayout";
import { useAuth } from "@/context/AuthContext";
import { ApiError, errorMessage } from "@/lib/api";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type Errors = Partial<Record<"name" | "email" | "company" | "password", string>>;

function validate(v: { name: string; email: string; company: string; password: string }): Errors {
  const e: Errors = {};
  if (v.name.trim().length < 2) e.name = "Enter your full name.";
  if (!EMAIL_RE.test(v.email.trim())) e.email = "Enter a valid email address, like name@company.com.";
  if (v.company.trim().length < 2) e.company = "Enter your company name.";
  if (v.password.length < 8) e.password = "Use at least 8 characters.";
  else if (!/[A-Za-z]/.test(v.password) || !/\d/.test(v.password)) e.password = "Use at least one letter and one number.";
  return e;
}

export default function RegisterPage() {
  const router = useRouter();
  const { register } = useAuth();

  const [form, setForm] = useState({ name: "", email: "", company: "", password: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState("");
  const [accountExists, setAccountExists] = useState(false);
  const [loading, setLoading] = useState(false);

  const update = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = { ...form, [key]: e.target.value };
    setForm(next);
    if (touched) setErrors(validate(next));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setError("");
    setAccountExists(false);
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setLoading(true);
    try {
      await register({
        name: form.name.trim(),
        email: form.email.trim(),
        company: form.company.trim(),
        password: form.password,
      });
      router.push("/verify-otp");
    } catch (err) {
      if (err instanceof ApiError && err.code === "exists") setAccountExists(true);
      setError(errorMessage(err));
      setLoading(false);
    }
  };

  const rules = [
    { ok: form.password.length >= 8, text: "8+ characters" },
    { ok: /[A-Za-z]/.test(form.password) && /\d/.test(form.password), text: "a letter and a number" },
  ];

  return (
    <AuthLayout
      title="Set up your workspace."
      subtitle="Takes a minute. We'll email you a code to confirm the address, then open your dashboard."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-indigo-600 hover:text-indigo-700 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full name" icon={UserRound} error={errors.name}>
            {(a) => (
              <input {...a} autoComplete="name" autoFocus value={form.name} onChange={update("name")} placeholder="Amaya Perera" className="auth-input has-icon" />
            )}
          </Field>
          <Field label="Company" icon={Building2} error={errors.company}>
            {(a) => (
              <input {...a} autoComplete="organization" value={form.company} onChange={update("company")} placeholder="Acme Holdings" className="auth-input has-icon" />
            )}
          </Field>
        </div>

        <Field label="Work email" icon={Mail} error={errors.email}>
          {(a) => (
            <input
              {...a}
              type="email"
              inputMode="email"
              autoComplete="email"
              value={form.email}
              onChange={update("email")}
              placeholder="you@company.com"
              className="auth-input has-icon"
            />
          )}
        </Field>

        <Field label="Password" error={errors.password}>
          {(a) => (
            <div>
              <PasswordInput
                {...a}
                autoComplete="new-password"
                value={form.password}
                onChange={update("password")}
                placeholder="Create a password"
              />
              <PasswordStrength password={form.password} />
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                {rules.map((r) => (
                  <li key={r.text} className={`flex items-center gap-1 text-[11px] ${r.ok ? "text-[#059669]" : "text-[#64748B]"}`}>
                    <Check className={`h-3 w-3 ${r.ok ? "opacity-100" : "opacity-30"}`} />
                    {r.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Field>

        <FormError message={error} />
        {accountExists && (
          <p className="text-[13px] text-[#475569]">
            <Link href="/login" className="font-semibold text-indigo-600 hover:text-indigo-700 hover:underline">
              Sign in instead
            </Link>{" "}
            or{" "}
            <Link href="/forgot-password" className="font-semibold text-indigo-600 hover:text-indigo-700 hover:underline">
              reset your password
            </Link>
            .
          </p>
        )}

        <SubmitButton loading={loading}>
          Create workspace
          {!loading && <ArrowRight className="h-4 w-4" />}
        </SubmitButton>

        <p className="text-center text-xs leading-relaxed text-[#64748B]">
          Your workspace starts with sample data so you can explore. You can clear it any time.
        </p>
      </form>
    </AuthLayout>
  );
}
