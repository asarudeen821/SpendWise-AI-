import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { refresh } from '@/api/auth';
import { normalizeSession } from '@/api/normalize';
import { Button } from '@/components/ui/button';
import { useIdleTimeout } from '@/hooks/useIdleTimeout';
import { useEndSession } from '@/hooks/useSignOut';
import { formatCountdown } from '@/lib/idle';
import { session } from '@/lib/session';

interface IdleTimeoutDialogProps {
  warningMs?: number;
  limitMs?: number;
}

/** Mounted once for all signed-in screens: "Still there?" after 28 quiet minutes. */
export function IdleTimeoutDialog({ warningMs, limitMs }: IdleTimeoutDialogProps) {
  const location = useLocation();
  const endSession = useEndSession();
  const [staying, setStaying] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const here = `${location.pathname}${location.search}`;

  const { secondsLeft, stay } = useIdleTimeout({
    warningMs,
    limitMs,
    onTimeout: () => void endSession('expired', here),
  });
  const open = secondsLeft !== null;

  useEffect(() => {
    if (open) buttonRef.current?.focus();
  }, [open]);

  if (secondsLeft === null) return null;

  const onStay = async () => {
    setStaying(true);
    try {
      session.signIn(normalizeSession(await refresh()));
      stay();
    } catch {
      await endSession('expired', here);
    } finally {
      setStaying(false);
    }
  };

  // One button, so Tab stays on it; Escape means "I'm still here"
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') event.preventDefault();
    if (event.key === 'Escape') void onStay();
  };

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-foreground/50 p-4"
      onKeyDown={onKeyDown}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="idle-title"
        aria-describedby="idle-body"
        className="w-full max-w-[400px] rounded-[14px] border border-border bg-card p-6 shadow-lg"
      >
        <h2 id="idle-title" className="font-heading text-xl font-semibold">
          Still there?
        </h2>
        <p id="idle-body" className="mt-2 text-muted-foreground">
          You'll be signed out in{' '}
          <span className="font-semibold tabular-nums text-foreground">
            {formatCountdown(secondsLeft)}
          </span>
        </p>
        <Button
          ref={buttonRef}
          className="mt-5 w-full"
          disabled={staying}
          onClick={() => void onStay()}
        >
          {staying ? (
            <>
              <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Staying signed in…
            </>
          ) : (
            'Stay signed in'
          )}
        </Button>
      </div>
    </div>
  );
}
