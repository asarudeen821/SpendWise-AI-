import React from 'react';
import { LucideIcon } from 'lucide-react';

interface KpiCardProps {
  title: string;
  value: string;
  subtitle: string;
  icon: LucideIcon;
  accent?: 'indigo' | 'azure' | 'emerald' | 'amber' | 'rose';
  trend?: string;
}

const ACCENT_MAP = {
  indigo: { icon: 'from-indigo-500 to-violet-500', glow: 'bg-indigo-500/10' },
  azure: { icon: 'from-sky-500 to-indigo-500', glow: 'bg-sky-500/10' },
  emerald: { icon: 'from-emerald-500 to-teal-500', glow: 'bg-emerald-500/10' },
  amber: { icon: 'from-amber-400 to-orange-500', glow: 'bg-amber-500/10' },
  rose: { icon: 'from-rose-500 to-pink-500', glow: 'bg-rose-500/10' },
};

export function KpiCard({
  title,
  value,
  subtitle,
  icon: Icon,
  accent = 'azure',
  trend,
}: KpiCardProps) {
  const tone = ACCENT_MAP[accent];
  return (
    <div className="kt-card card-hover relative overflow-hidden p-5">
      <div
        className={`pointer-events-none absolute -top-10 -right-10 h-32 w-32 rounded-full blur-2xl ${tone.glow}`}
      />
      <div className="relative flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {title}
          </p>
          <p className="font-display mt-2 text-[26px] font-bold tracking-tight text-[#20212B] tabular-nums">
            {value}
          </p>
        </div>
        <div
          className={`rounded-xl bg-linear-to-br p-2.5 text-white shadow-lg shadow-slate-900/10 ${tone.icon}`}
        >
          <Icon className="h-5 w-5" />
        </div>
      </div>
      <div className="relative mt-3.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
        <span className="text-slate-500">{subtitle}</span>
        {trend && (
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-600 tabular-nums">
            {trend}
          </span>
        )}
      </div>
    </div>
  );
}
