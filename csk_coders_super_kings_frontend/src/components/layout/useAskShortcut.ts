import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { paths } from '@/lib/paths';

/** The question box on Ask SpendWise (set in Composer). */
const ASK_BOX = 'textarea[data-ask-box]';
/** Frames to wait for the Ask page to show its question box after moving there. */
const MAX_FRAMES = 60;

/** Put the cursor in the question box once it is on screen. */
function focusAskBox(frames = MAX_FRAMES) {
  const box = document.querySelector<HTMLTextAreaElement>(ASK_BOX);
  if (box) {
    box.focus();
    return;
  }
  if (frames > 0) requestAnimationFrame(() => focusAskBox(frames - 1));
}

/**
 * Alt + Space opens Ask SpendWise from any company page and puts the cursor in the question box
 * (on the Ask page it just moves the cursor there). Nothing happens while a dialog or drawer is
 * open, so a half-filled form is never left behind.
 */
export function useAskShortcut(companySlug: string) {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    const askPath = paths.ask(companySlug);
    const onKey = (event: KeyboardEvent) => {
      const space = event.code === 'Space' || event.key === ' ' || event.key === 'Spacebar';
      if (!event.altKey || !space || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.isComposing || event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      event.preventDefault();
      if (event.repeat) return;
      if (pathname === askPath || pathname.startsWith(`${askPath}/`)) {
        focusAskBox();
        return;
      }
      navigate(askPath);
      focusAskBox();
    };
    // Capture phase: runs before any box or menu on the page can stop the key
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [companySlug, navigate, pathname]);
}
