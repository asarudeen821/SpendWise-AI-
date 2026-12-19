import { animate } from 'framer-motion';
import { useEffect, useRef } from 'react';

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Smooth framer-motion entrance each time the page changes (`key` is the URL path): the new page
 * fades up a few pixels. Short and blur-free, so text is readable at once on every page change. The first page is skipped, because the frame already fades
 * it in (.sw-fade). Looks only: nothing is remounted or refetched, the styles are removed once
 * it ends, and it is off for people who ask for less motion.
 */
export function usePageEnter<T extends HTMLElement>(key: string) {
  const ref = useRef<T>(null);
  const first = useRef(true);

  useEffect(() => {
    const el = ref.current;
    if (first.current) {
      first.current = false;
      return;
    }
    if (!el || typeof window.matchMedia !== 'function') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const clear = () => {
      el.style.removeProperty('opacity');
      el.style.removeProperty('transform');
      el.style.removeProperty('filter');
    };
    const controls = animate(el, { opacity: [0.5, 1], y: [6, 0] }, { duration: 0.24, ease: EASE });
    controls.then(clear, clear);
    return () => {
      controls.stop();
      clear();
    };
  }, [key]);

  return ref;
}
