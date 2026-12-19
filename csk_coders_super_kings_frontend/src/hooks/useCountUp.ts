import { useEffect, useState } from 'react';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Counts from 0 up to `target` with an ease-out over `durationMs`.
 * With reduced motion turned on, or no animation frames (tests), it shows the target at once.
 */
export function useCountUp(target: number, durationMs = 1200): number {
  const animate = !prefersReducedMotion() && typeof requestAnimationFrame === 'function';
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!animate) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - (1 - t) ** 3;
      setValue(Math.round(target * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [animate, target, durationMs]);

  return animate ? value : target;
}
