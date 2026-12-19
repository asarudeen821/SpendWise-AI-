import { motion, useReducedMotion, type MotionProps } from 'framer-motion';
import { Card } from '@/components/ui/card';

/**
 * Motion primitives for the Overview dashboard (Corbel-inspired).
 * Things arrive fast and settle long; stay still when prefers-reduced-motion is enabled.
 *
 * Sections rise through a CSS variable (--sw-ey, used by `translate` in design.css) rather than
 * `transform`, so they never fight the 3D tilt or hover lift on cards.
 */

export const DASH_EASE = [0.16, 1, 0.3, 1] as const;
export const DASH_IN_OUT = [0.65, 0, 0.35, 1] as const;
export const DASH_BACK = [0.22, 1, 0.36, 1] as const;

/** A card that can animate (same props and markup as Card). */
export const MotionCard = motion.create(Card);

/** Props that make a section land in reading order: rise, settle, no overshoot. */
export function useRise() {
  const reduce = useReducedMotion();
  return (index = 0): MotionProps =>
    reduce
      ? { initial: false }
      : {
          initial: { opacity: 0, '--sw-ey': '12px' } as MotionProps['initial'],
          animate: { opacity: 1, '--sw-ey': '0px' } as MotionProps['animate'],
          transition: { duration: 0.5, ease: DASH_EASE, delay: 0.04 + index * 0.04 },
        };
}
