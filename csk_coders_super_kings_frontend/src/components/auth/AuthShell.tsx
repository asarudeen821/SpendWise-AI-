import type { ReactNode } from 'react';
import { Logo } from '@/components/common/Logo';
import { trackSpotlight } from '@/lib/spotlight';
import { cn } from '@/lib/utils';
import { SignInBackdrop } from './SignInBackdrop';
import { SignInMotionScope, StageGlow } from './SignInMotion';
import '@/styles/signin.css';

/**
 * Logo inside a centred glass card, on the same night stage as Sign in (light beams, soft orbs,
 * a glow that follows the mouse). Used by the 2-step check, forgot password, invite, 404, terms,
 * privacy and the placeholder screens. Looks only: the card holds whatever the page puts in it.
 */
export function AuthShell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <SignInMotionScope>
      <main className="si-stage flex min-h-screen flex-col items-center justify-center px-4 py-10">
        {/* The card comes first; the stage layers below are absolute with a negative z-index,
            so they still paint behind it and take no space */}
        <div className="si-rise w-full max-w-[440px]">
          <div>
            <div className="si-frame">
              <div
                className={cn('si-card rounded-[18px] p-6 sm:p-7', className)}
                onPointerMove={trackSpotlight}
              >
                <Logo className="mb-5" />
                {children}
              </div>
            </div>
          </div>
        </div>

        <SignInBackdrop />
        <StageGlow />
        <div className="si-orb si-orb--a" aria-hidden="true" />
        <div className="si-orb si-orb--b" aria-hidden="true" />
        <div className="si-orb si-orb--c" aria-hidden="true" />
      </main>
    </SignInMotionScope>
  );
}
