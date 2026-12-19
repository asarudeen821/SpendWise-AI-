import React from "react";

type BadgeVariant =
  | "neutral"
  | "indigo"
  | "azure"
  | "emerald"
  | "amber"
  | "rose";

const VARIANT_STYLES: Record<BadgeVariant, string> = {
  neutral: "bg-slate-100 text-slate-700 border-slate-200/80",
  indigo: "bg-indigo-50 text-indigo-700 border-indigo-200/80",
  azure: "bg-sky-50 text-sky-700 border-sky-200/80",
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-200/80",
  amber: "bg-amber-50 text-amber-700 border-amber-200/80",
  rose: "bg-rose-50 text-rose-700 border-rose-200/80",
};

export function Badge({
  children,
  variant = "neutral",
  className = "",
}: {
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${VARIANT_STYLES[variant]} ${className}`}
    >
      {children}
    </span>
  );
}
