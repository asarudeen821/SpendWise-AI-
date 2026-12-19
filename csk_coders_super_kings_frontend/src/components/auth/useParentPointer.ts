import { useMotionValue, useReducedMotion } from 'framer-motion';
import { useEffect, useRef } from 'react';

/**
 * Pointer position over the parent element, as motion values (for glows and parallax).
 * Mouse only, and nothing at all for people who ask for less motion: the values stay at rest.
 */
export function useParentPointer() {
  const ref = useRef<HTMLDivElement>(null);
  const x = useMotionValue(-1000);
  const y = useMotionValue(-1000);
  const nx = useMotionValue(0);
  const ny = useMotionValue(0);
  const reduce = useReducedMotion();

  useEffect(() => {
    const parent = ref.current?.parentElement;
    if (!parent || reduce) return;
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const r = parent.getBoundingClientRect();
      x.set(e.clientX - r.left);
      y.set(e.clientY - r.top);
      nx.set((e.clientX - r.left) / r.width - 0.5);
      ny.set((e.clientY - r.top) / r.height - 0.5);
    };
    const leave = () => {
      x.set(-1000);
      y.set(-1000);
      nx.set(0);
      ny.set(0);
    };
    parent.addEventListener('pointermove', move);
    parent.addEventListener('pointerleave', leave);
    return () => {
      parent.removeEventListener('pointermove', move);
      parent.removeEventListener('pointerleave', leave);
    };
  }, [x, y, nx, ny, reduce]);

  return { ref, x, y, nx, ny };
}
