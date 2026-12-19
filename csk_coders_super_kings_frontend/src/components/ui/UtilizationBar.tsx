import React from "react";

interface UtilizationBarProps {
  purchased: number;
  active: number;
  rarelyUsed: number;
  unused: number;
  departed: number;
}

export function UtilizationBar({
  purchased,
  active,
  rarelyUsed,
  unused,
  departed,
}: UtilizationBarProps) {
  const safeTotal = Math.max(1, purchased);
  const activePct = (active / safeTotal) * 100;
  const rarePct = (rarelyUsed / safeTotal) * 100;
  const wastePct = ((unused + departed) / safeTotal) * 100;
  const utilPct = Math.round(activePct);

  return (
    <div className="w-full min-w-[140px]">
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-700 tabular-nums">{utilPct}% active</span>
        <span className="text-slate-400 tabular-nums">
          {active}/{purchased} seats
        </span>
      </div>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className="bg-emerald-500 transition-all"
          style={{ width: `${activePct}%` }}
          title={`Active: ${active}`}
        />
        <div
          className="bg-amber-400 transition-all"
          style={{ width: `${rarePct}%` }}
          title={`Rarely used: ${rarelyUsed}`}
        />
        <div
          className="bg-rose-500 transition-all"
          style={{ width: `${wastePct}%` }}
          title={`Unused / Departed: ${unused + departed}`}
        />
      </div>
    </div>
  );
}
