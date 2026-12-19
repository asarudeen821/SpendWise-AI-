import { useCallback, useEffect, useRef, useState } from 'react';
import { IDLE_LIMIT_MS, IDLE_WARNING_MS } from '@/lib/idle';

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart'] as const;

interface IdleOptions {
  warningMs?: number;
  limitMs?: number;
  /** Called once when the countdown reaches zero. */
  onTimeout: () => void;
}

/**
 * Watches for input. After `warningMs` of quiet it reports the seconds left until
 * `limitMs`; from then on input no longer resets it, only `stay()` does.
 * Uses timestamps, so a throttled background tab still signs out on time.
 */
export function useIdleTimeout({
  warningMs = IDLE_WARNING_MS,
  limitMs = IDLE_LIMIT_MS,
  onTimeout,
}: IdleOptions) {
  const lastActive = useRef(0);
  const warning = useRef(false);
  const timedOut = useRef(false);
  const onTimeoutRef = useRef(onTimeout);
  useEffect(() => {
    onTimeoutRef.current = onTimeout;
  });
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const stay = useCallback(() => {
    lastActive.current = Date.now();
    warning.current = false;
    timedOut.current = false;
    setSecondsLeft(null);
  }, []);

  useEffect(() => {
    lastActive.current = Date.now();
    warning.current = false;
    timedOut.current = false;

    const onActivity = () => {
      if (!warning.current) lastActive.current = Date.now();
    };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));

    const tick = () => {
      const idle = Date.now() - lastActive.current;
      if (idle >= limitMs) {
        if (!timedOut.current) {
          timedOut.current = true;
          setSecondsLeft(0);
          onTimeoutRef.current();
        }
      } else if (idle >= warningMs) {
        warning.current = true;
        setSecondsLeft(Math.ceil((limitMs - idle) / 1000));
      }
    };
    const id = window.setInterval(tick, 1000);

    return () => {
      window.clearInterval(id);
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
    };
  }, [warningMs, limitMs]);

  return { secondsLeft, stay };
}
