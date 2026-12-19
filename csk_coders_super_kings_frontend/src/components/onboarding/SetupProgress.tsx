import type { ReactNode } from 'react';
import { progressText } from '@/lib/onboardingOptions';

interface SetupProgressProps {
  completedCount: number;
  /** 'bar' (default) is the slim bar; 'ring' is the round gauge on the dark sidebar. */
  variant?: 'bar' | 'ring';
  /** Ring only: shown beside the gauge, above the time left. */
  heading?: ReactNode;
}

const RADIUS = 28;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** Progress as a bar or ring. The graphic is decoration; the full text is read out. */
export function SetupProgress({ completedCount, variant = 'bar', heading }: SetupProgressProps) {
  const { percent, text } = progressText(completedCount);

  if (variant === 'ring') {
    const left = text.split(' · ')[1];
    return (
      <div className="flex items-center gap-4">
        <div className="relative size-[68px] shrink-0" aria-hidden="true">
          <svg viewBox="0 0 68 68" className="size-full -rotate-90">
            <circle
              cx="34"
              cy="34"
              r={RADIUS}
              fill="none"
              strokeWidth="6"
              className="stroke-white/10"
            />
            <circle
              cx="34"
              cy="34"
              r={RADIUS}
              fill="none"
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={CIRCUMFERENCE * (1 - percent / 100)}
              className="stroke-[#fed7a5] transition-[stroke-dashoffset] duration-500 motion-reduce:transition-none"
            />
          </svg>
          <span className="absolute inset-0 grid place-items-center text-sm font-bold text-white">
            {percent}%
          </span>
        </div>
        <p className="sr-only">{text}</p>
        <div className="min-w-0">
          {heading}
          <p aria-hidden="true" className="mt-0.5 text-xs text-white/60">
            {left ? left.charAt(0).toUpperCase() + left.slice(1) : 'All done'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <div className="h-1.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500 motion-reduce:transition-none"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-xs font-medium text-muted-foreground">{text}</p>
    </div>
  );
}
