import { useIsMutating, useMutationState } from '@tanstack/react-query';
import { AnimatePresence, m } from 'framer-motion';
import { ArrowBigUpDash, LockKeyhole, ShieldCheck, UserRound } from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { session } from '@/lib/session';
import { trackSpotlight } from '@/lib/spotlight';
import { SignInBackdrop } from './SignInBackdrop';
import { SignInHero, type SignInHeroProps } from './SignInHero';
import { SignInMotionScope, StageGlow, TiltCard } from './SignInMotion';
import { useSteadyStage } from './useSteadyStage';
import '@/styles/signin.css';

/**
 * The design shared by Sign in (/login) and Sign up (/signup): the cinematic hero on the left,
 * and on the right the night background with data beams, the avatar, and the glass card that
 * leans towards the mouse. Each page passes its own card content. Nothing here changes how
 * signing in or signing up works: it only watches it.
 */

type UnlockModule = typeof import('./UnlockOverlay');

/**
 * The avatar above the card: "checking" while a request is out, "denied" for a moment when one
 * fails, and the unlock animation the moment the session becomes signed in.
 */
function useAvatarState(unlockMessage: string) {
  const avatarRef = useRef<HTMLSpanElement>(null);
  const checking = useIsMutating() > 0;

  // Newest failed request (wrong password or code, email taken, offline): one shake for each
  const lastFailure = useMutationState({
    filters: { status: 'error' },
    select: (m) => m.state.submittedAt,
  }).reduce((a, b) => Math.max(a, b), 0);
  const seenFailure = useRef(lastFailure);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    if (lastFailure <= seenFailure.current) return;
    seenFailure.current = lastFailure;
    setDenied(true);
    const t = window.setTimeout(() => setDenied(false), 650);
    return () => window.clearTimeout(t);
  }, [lastFailure]);

  // Signed in: play the unlock (not in tests)
  useEffect(() => {
    if (import.meta.env.MODE === 'test') return;
    let unlock: UnlockModule | null = null;
    let active = true;
    // Loaded ahead, so it is ready the instant the session is signed in
    import('./UnlockOverlay')
      .then((mod) => {
        if (active) unlock = mod;
      })
      .catch(() => {});
    let wasSignedIn = session.get().status === 'signedIn';
    const unsubscribe = session.subscribe(() => {
      const { status, user } = session.get();
      const justSignedIn = status === 'signedIn' && !wasSignedIn;
      wasSignedIn = status === 'signedIn';
      if (!justSignedIn || !unlock || !avatarRef.current) return;
      unlock.playUnlock({
        avatar: avatarRef.current,
        firstName: user?.name.split(' ')[0],
        message: unlockMessage,
      });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [unlockMessage]);

  return { avatarRef, state: denied ? 'denied' : checking ? 'checking' : 'idle' } as const;
}

/** "Caps Lock is on" while typing in a password box: a common reason for a wrong password. */
function useCapsLockHint() {
  const [on, setOn] = useState(false);
  const isPassword = (el: EventTarget) => el instanceof HTMLInputElement && el.id === 'password';
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (isPassword(e.target)) setOn(e.getModifierState('CapsLock'));
  };
  const onBlur = (e: FocusEvent<HTMLElement>) => {
    if (isPassword(e.target)) setOn(false);
  };
  return {
    on,
    handlers: { onKeyDownCapture: onKey, onKeyUpCapture: onKey, onBlurCapture: onBlur },
  };
}

interface AuthSceneProps {
  hero: SignInHeroProps;
  /** Shown in the unlock pill, e.g. "Unlocked" (sign in) or "Account ready" (sign up). */
  unlockMessage: string;
  /** Under the card on small screens, where the hero's footer is hidden. */
  note?: string;
  /** What goes inside the glass card. */
  children: ReactNode;
}

export function AuthScene({
  hero,
  unlockMessage,
  note = "Your company's data is visible only to your own team.",
  children,
}: AuthSceneProps) {
  const avatar = useAvatarState(unlockMessage);
  const capsLock = useCapsLockHint();
  const steadyRef = useSteadyStage<HTMLDivElement>();

  return (
    <SignInMotionScope>
      <div className="grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-2 lg:grid-rows-1">
        <SignInHero {...hero} />

        <main className="si-stage flex items-center justify-center px-4 py-10 sm:px-6 lg:py-12">
          <SignInBackdrop />
          <StageGlow />
          <div className="si-orb si-orb--a" aria-hidden="true" />
          <div className="si-orb si-orb--b" aria-hidden="true" />
          <div className="si-orb si-orb--c" aria-hidden="true" />

          <div ref={steadyRef} className="si-rise w-full max-w-[400px]">
            <div className="si-avatar-row mb-7 flex justify-center">
              <span
                ref={avatar.avatarRef}
                className="si-logo"
                data-state={avatar.state}
                aria-hidden="true"
              >
                <span className="rounded-full bg-white p-[3px]">
                  <span className="si-avatar grid size-16 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-indigo-500 via-primary to-violet-600 text-white">
                    <UserRound className="si-avatar-person size-9" strokeWidth={1.75} />
                  </span>
                </span>
                <span className="si-avatar-badge absolute -bottom-0.5 -right-0.5 grid size-6 place-items-center rounded-full bg-white text-primary shadow-md ring-2 ring-white">
                  <LockKeyhole className="size-3.5" strokeWidth={2.25} />
                </span>
              </span>
            </div>

            <TiltCard>
              <AnimatePresence>
                {capsLock.on && (
                  <m.div
                    key="caps"
                    aria-hidden="true"
                    className="absolute -top-3.5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 shadow-md ring-1 ring-amber-200"
                    initial={{ opacity: 0, y: 6, scale: 0.9 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.9 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 26 }}
                  >
                    <ArrowBigUpDash className="size-3.5" />
                    Caps Lock is on
                  </m.div>
                )}
              </AnimatePresence>
              <p className="sr-only" aria-live="polite">
                {capsLock.on ? 'Caps Lock is on' : ''}
              </p>
              <div className="si-frame">
                <div
                  className="si-card p-6 sm:p-8"
                  onPointerMove={trackSpotlight}
                  {...capsLock.handlers}
                >
                  {children}
                </div>
              </div>
            </TiltCard>

            <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-indigo-200/90 lg:hidden">
              <ShieldCheck className="size-3.5 text-indigo-300" aria-hidden="true" />
              {note}
            </p>
          </div>
        </main>
      </div>
    </SignInMotionScope>
  );
}
