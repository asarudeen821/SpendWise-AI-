import { useEffect } from 'react';

/** Cards this size or smaller (stat tiles, half-width cards) tilt; full-width panels and tables only get the light. */
const TILT_MAX_W = 640;
const TILT_MAX_H = 280;
/** Most a small card leans, in degrees. */
const MAX_TILT = 2.5;

/**
 * Depth for every card (.sw-card) in the app: a soft light follows the mouse across it, and small
 * cards lean a little towards it in 3D (styles in design.css). One listener for the whole page;
 * mouse only, and off for people who ask for less motion. Looks only: nothing is clicked or moved.
 */
export function useCardDepth() {
  useEffect(() => {
    const fine = window.matchMedia?.('(hover: hover) and (pointer: fine)');
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!fine?.matches) return;

    let current: HTMLElement | null = null;
    let frame = 0;

    const reset = (card: HTMLElement) => {
      card.style.removeProperty('--sw-rx');
      card.style.removeProperty('--sw-ry');
      card.removeAttribute('data-depth');
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const target = e.target instanceof Element ? e.target : null;
      const card = target?.closest<HTMLElement>('.sw-card') ?? null;
      if (current && current !== card) reset(current);
      current = card;
      if (!card) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width;
        const y = (e.clientY - r.top) / r.height;
        card.style.setProperty('--sw-px', `${(x * 100).toFixed(1)}%`);
        card.style.setProperty('--sw-py', `${(y * 100).toFixed(1)}%`);
        const small = r.width <= TILT_MAX_W && r.height <= TILT_MAX_H;
        if (small && !reduce?.matches) {
          card.setAttribute('data-depth', 'tilt');
          card.style.setProperty('--sw-rx', `${((0.5 - y) * MAX_TILT).toFixed(2)}deg`);
          card.style.setProperty('--sw-ry', `${((x - 0.5) * MAX_TILT).toFixed(2)}deg`);
        } else {
          reset(card);
        }
      });
    };
    const onLeave = () => {
      if (current) reset(current);
      current = null;
    };

    document.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      if (current) reset(current);
    };
  }, []);
}
