import { motion, useReducedMotion } from 'framer-motion';
import type { CSSProperties } from 'react';
import { DASH_EASE } from './dashMotion';

interface GrowBarProps {
  /** Filled share, 0 to 100. */
  pct: number;
  className?: string;
  style?: CSSProperties;
  delay?: number;
}

/** A bar that fills from empty to its value when it first shows (framer-motion). */
export function GrowBar({ pct, className, style, delay = 0 }: GrowBarProps) {
  const reduce = useReducedMotion();
  const width = `${Math.max(0, Math.min(100, pct))}%`;
  return (
    <motion.span
      className={className}
      style={{ ...style, width }}
      initial={reduce ? false : { width: '0%' }}
      animate={{ width }}
      transition={{ duration: reduce ? 0 : 0.7, ease: DASH_EASE, delay: reduce ? 0 : 0.15 + delay }}
    />
  );
}

/** A small ring that fills to a share (decoration next to a figure). */
export function RingGauge({ pct, className }: { pct: number; className?: string }) {
  const reduce = useReducedMotion();
  const value = Math.max(0, Math.min(100, pct)) / 100;
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" focusable="false" className={className}>
      <circle cx="20" cy="20" r="16" fill="none" strokeWidth="5" className="sw-ring-track" />
      <motion.circle
        cx="20"
        cy="20"
        r="16"
        fill="none"
        strokeWidth="5"
        strokeLinecap="round"
        className="sw-ring-fill"
        transform="rotate(-90 20 20)"
        initial={reduce ? false : { pathLength: 0 }}
        animate={{ pathLength: value }}
        transition={{ duration: reduce ? 0 : 0.8, ease: DASH_EASE, delay: reduce ? 0 : 0.2 }}
      />
    </svg>
  );
}
