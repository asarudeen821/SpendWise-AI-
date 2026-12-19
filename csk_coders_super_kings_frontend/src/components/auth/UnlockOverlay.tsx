import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Unlock } from './UnlockAnimation';

/**
 * The "unlocked" moment after a correct email and password on /login.
 *
 * Sign-in itself is not slowed down: the app moves on to the next page at once, as before. This
 * overlay sits on top for about 2 seconds, on a frozen copy of the sign-in screen: the padlock on
 * the avatar opens, the ring turns green, then a circle opens from the avatar and shows the page
 * underneath. A click or any key skips it. People who ask for less motion never see it.
 */

let playing = false;

/**
 * Plays the unlock over the page. Call it the moment the session becomes signed in, while the
 * sign-in screen is still in the DOM (it is copied as the starting picture).
 */
export function playUnlock({
  avatar,
  firstName,
  message,
}: {
  avatar: HTMLElement;
  firstName?: string;
  message?: string;
}) {
  if (playing) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const page = document.getElementById('root');
  if (!page) return;

  // A still copy of the sign-in screen: no ids, no focus, no animations, no avatar (drawn live)
  const rect = avatar.getBoundingClientRect();
  const snapshot = page.cloneNode(true) as HTMLElement;
  snapshot.style.width = `${page.getBoundingClientRect().width}px`;
  snapshot.removeAttribute('id');
  snapshot.setAttribute('inert', '');
  snapshot.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  snapshot.querySelectorAll<HTMLElement>('.si-logo').forEach((el) => {
    el.style.visibility = 'hidden';
  });
  // Keep what was typed in the email box, so the copy matches what was on screen
  const liveInputs = page.querySelectorAll('input');
  snapshot.querySelectorAll('input').forEach((input, i) => {
    if (input.type !== 'password') input.value = liveInputs[i]?.value ?? '';
  });

  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  playing = true;
  const cleanup = () => {
    playing = false;
    // Unmount after this event, not inside React's own update
    window.setTimeout(() => {
      root.unmount();
      host.remove();
    }, 0);
  };
  // Draw it now, before the app swaps the page, so there is no flash of the next screen
  flushSync(() => {
    root.render(
      <Unlock
        rect={rect}
        firstName={firstName}
        message={message}
        snapshot={snapshot}
        onDone={cleanup}
      />,
    );
  });
}
