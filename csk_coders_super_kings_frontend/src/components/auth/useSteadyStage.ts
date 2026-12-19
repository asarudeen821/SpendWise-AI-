import { useLayoutEffect, useRef } from 'react';

/** Smallest space kept above and below the column when a grown card needs the room. */
const EDGE_GAP = 4;

/** Set on <html> while the whole sign-in column fits the window: the page then cannot scroll. */
const STILL_ATTR = 'data-si-still';

/**
 * Keeps the sign-in column still when its height changes (an error under a field, the
 * wrong-password message, the next sign-up step). The stage centres the column, so without
 * this the card's top and bottom both jump by half of every change, and a taller card can
 * make the whole page scroll.
 *
 * How: when the page settles, the column's centred top is read and then held with a top
 * margin, so a change only moves the card's bottom edge. The card may also use the stage's
 * top and bottom padding. Only when the window is too short for the grown card does the column rise,
 * and only by what is needed to stay inside the window, so the page does not start to scroll.
 * While the column fits, the page is also locked (see signin.css), so a touchpad or wheel
 * cannot move it; when it does not fit, normal scrolling stays on so nothing is cut off.
 * A new window size (or late web fonts) centres it again. Layout only: no motion, colour or
 * flow changes.
 */
export function useSteadyStage<T extends HTMLElement>() {
  const ref = useRef<T>(null);

  useLayoutEffect(() => {
    const column = ref.current;
    const stage = column?.parentElement;
    if (!column || !stage) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let held = 0; // centred distance from the stage's top padding
    let padTop = 0;
    let stageHeight = 0; // stage height when the page settled (the window's share)

    const release = () => {
      column.style.alignSelf = '';
      column.style.marginTop = '';
      column.style.marginBottom = '';
    };

    const root = document.documentElement;

    // Held top, lifted only by what a grown card needs to stay inside the stage
    const place = () => {
      const fits = stageHeight - padTop - column.offsetHeight - EDGE_GAP;
      // May rise into the stage's top padding too, down to a small gap
      const highest = -Math.max(0, padTop - EDGE_GAP);
      const offset = Math.max(highest, Math.min(held, fits));
      column.style.marginTop = `${offset}px`;
      root.toggleAttribute(STILL_ATTR, column.offsetHeight + 2 * EDGE_GAP <= stageHeight);
    };

    // Centre as designed, then hold that top
    const hold = () => {
      release();
      const styles = getComputedStyle(stage);
      padTop = parseFloat(styles.paddingTop) || 0;
      const padBottom = parseFloat(styles.paddingBottom) || 0;
      held = Math.max(0, column.offsetTop - padTop);
      // The window's share of the stage (below the logo bar on narrow screens)
      stageHeight = window.innerHeight - (stage.getBoundingClientRect().top + window.scrollY);
      column.style.alignSelf = 'flex-start';
      column.style.marginBottom = `${-Math.max(0, padBottom - EDGE_GAP)}px`;
      place();
    };

    hold();

    // Height changes inside the card (errors, steps) move only the bottom edge
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    observer?.observe(column);

    let alive = true;
    document.fonts?.ready.then(() => {
      if (alive) hold();
    });

    const onResize = () => {
      if (window.innerWidth === width && window.innerHeight === height) return;
      width = window.innerWidth;
      height = window.innerHeight;
      hold();
    };
    window.addEventListener('resize', onResize);

    return () => {
      alive = false;
      observer?.disconnect();
      window.removeEventListener('resize', onResize);
      root.removeAttribute(STILL_ATTR);
      release();
    };
  }, []);

  return ref;
}
