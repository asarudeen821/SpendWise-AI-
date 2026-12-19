import { useEffect, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Clock, LogOut, ShieldCheck, type LucideIcon } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Logo } from '@/components/common/Logo';
import { SignInBackdrop } from '@/components/auth/SignInBackdrop';
import { SignInMotionScope, StageGlow } from '@/components/auth/SignInMotion';
import { Button } from '@/components/ui/button';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { env } from '@/lib/env';
import { loginPath, paths } from '@/lib/paths';
import { safeNext } from '@/lib/postLoginPath';
import { session } from '@/lib/session';
import { trackSpotlight } from '@/lib/spotlight';
import { getDraftRef, parseReason, type SignedOutReason } from '@/lib/signedOut';
import { cn } from '@/lib/utils';
import '@/styles/signin.css';

interface Content {
  icon: LucideIcon;
  tone: string;
  title: string;
  body: string;
  action: string;
}

// Words, icons and colours from the design board
const CONTENT: Record<SignedOutReason, Content> = {
  manual: {
    icon: LogOut,
    tone: 'bg-primary/10 text-primary',
    title: "You've signed out",
    body: 'You signed out of SpendWise on this device. Your companies and data are safe.',
    action: 'Sign in again',
  },
  all: {
    icon: ShieldCheck,
    tone: 'bg-success/10 text-success',
    title: 'Signed out on all devices',
    body: 'You are now signed out of SpendWise on every phone, laptop and browser, including this one. Anyone using your old session will need your password and code again.',
    action: 'Sign in again',
  },
  expired: {
    icon: Clock,
    tone: 'bg-warning/10 text-warning',
    title: 'Please sign in again',
    body: 'For your security, we signed you out after 30 minutes without activity. Sign in to pick up where you left off.',
    action: 'Sign in and continue',
  },
};

const linkClass =
  'rounded-sm text-sm font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** /signed-out?reason=manual|all|expired. Wipes whatever is left of the session on arrival. */
export default function SignedOut() {
  const [searchParams] = useSearchParams();
  const reason = parseReason(searchParams.get('reason'));
  const next = safeNext(searchParams.get('next'));
  const queryClient = useQueryClient();
  const { icon: Icon, tone, title, body, action } = CONTENT[reason];
  useDocumentTitle(title);

  // Access token and company id live in session; cached data lives in the query cache
  useEffect(() => {
    session.clear();
    queryClient.clear();
  }, [queryClient]);

  const draftRef = reason === 'expired' ? getDraftRef() : null;

  return (
    <SignInMotionScope>
      <main className="si-stage flex min-h-screen items-center justify-center px-4 py-10">
        <SignInBackdrop />
        <StageGlow />
        <div className="si-orb si-orb--a" aria-hidden="true" />
        <div className="si-orb si-orb--b" aria-hidden="true" />
        <div className="si-orb si-orb--c" aria-hidden="true" />
        <div className="si-rise w-full max-w-[500px]">
          <div>
            <div className="si-frame">
              <div className="si-card rounded-[18px] p-6 sm:p-12" onPointerMove={trackSpotlight}>
                <Logo />
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-6 grid size-[60px] place-items-center rounded-xl [&_svg]:size-6',
                    tone,
                  )}
                >
                  <Icon />
                </span>
                <h1 className="mt-6 font-heading text-[26px] font-semibold leading-tight">
                  {title}
                </h1>
                <p className="mt-2 text-muted-foreground">{body}</p>

                {draftRef && (
                  <Note>
                    Your note on <strong className="font-semibold">{draftRef}</strong> was saved as
                    a draft. You'll find it when you sign back in.
                  </Note>
                )}

                <Button asChild className="mt-6 w-full">
                  <Link to={reason === 'expired' ? loginPath(next) : paths.login}>{action}</Link>
                </Button>

                <p className="mt-5 text-center">
                  <a href={env.websiteUrl} className={linkClass}>
                    Go to the SpendWise website
                  </a>
                </p>

                {reason !== 'expired' && (
                  <p className="mt-5 text-center">
                    <Link to={paths.login} className={linkClass}>
                      Sign in with a different account
                    </Link>
                  </p>
                )}

                <p className="mt-5 text-center text-xs text-muted-foreground">
                  On a shared computer? Close this browser window too.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </SignInMotionScope>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="mt-5 rounded-control bg-warning/10 px-4 py-3 text-sm text-[#7C2D12]">
      {children}
    </p>
  );
}
