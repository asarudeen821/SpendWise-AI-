import type { PointerEvent } from 'react';

/** Redesign SpotlightCard tile: white card, soft shadow, light that follows the pointer. */
export const SPOTLIGHT_TILE =
  'sw-spotlight rounded-card border border-border bg-card shadow-[0_1px_2px_rgba(24,24,27,0.04),0_18px_40px_-20px_rgba(24,24,27,0.16)]';

/** Moves the spotlight (.sw-spotlight in globals.css) to the pointer. */
export function trackSpotlight(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--sw-mx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--sw-my', `${e.clientY - r.top}px`);
}
