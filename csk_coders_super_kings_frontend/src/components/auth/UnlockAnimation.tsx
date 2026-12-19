import {
  animate,
  motion,
  useMotionTemplate,
  useMotionValue,
  type AnimationPlaybackControls,
} from 'framer-motion';
import { Check, UserRound } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

/** The unlock animation itself; src/components/auth/UnlockOverlay.tsx decides when it plays. */

const PARTICLES = Array.from({ length: 14 }, (_, i) => {
  const angle = (i / 14) * Math.PI * 2 + (i % 2 ? 0.18 : 0);
  const distance = 62 + (i % 3) * 16;
  return {
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance,
    size: 4 + (i % 3) * 2,
    color: ['#8c5f4f', '#9e6752', '#fed7a5', '#10b981'][i % 4],
  };
});

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export interface UnlockProps {
  /** Where the avatar is on screen, so the animation starts exactly on top of it. */
  rect: DOMRect;
  firstName?: string;
  /** First words of the pill, e.g. "Unlocked" or "Account ready". */
  message?: string;
  /** Frozen copy of the sign-in screen, shown until the circle opens. */
  snapshot: HTMLElement;
  onDone: () => void;
}

export function Unlock({ rect, firstName, message = 'Unlocked', snapshot, onDone }: UnlockProps) {
  const snapshotHost = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxRadius = Math.hypot(
    Math.max(cx, window.innerWidth - cx),
    Math.max(cy, window.innerHeight - cy),
  );

  // The hole in the curtain that grows from the avatar and shows the new page
  const hole = useMotionValue(0);
  const mask = useMotionTemplate`radial-gradient(circle at ${cx}px ${cy}px, transparent ${hole}px, #000 calc(${hole}px + 1.5px))`;

  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    onDone();
  }, [onDone]);

  useLayoutEffect(() => {
    snapshotHost.current?.appendChild(snapshot);
  }, [snapshot]);

  useEffect(() => {
    const controls: AnimationPlaybackControls[] = [];
    // The form behind the avatar steps back while the lock opens
    const card = snapshot.querySelector<HTMLElement>('.si-frame');
    if (card) {
      controls.push(
        animate(
          card,
          { opacity: 0.35, scale: 0.97, filter: 'blur(3px)' },
          { duration: 0.4, ease: EASE_OUT },
        ),
      );
    }
    controls.push(
      animate(hole, maxRadius, { delay: 1.25, duration: 0.8, ease: [0.65, 0, 0.35, 1] }),
    );
    const end = window.setTimeout(finish, 2150);
    const skip = () => finish();
    window.addEventListener('keydown', skip);
    return () => {
      controls.forEach((c) => c.stop());
      window.clearTimeout(end);
      window.removeEventListener('keydown', skip);
    };
  }, [snapshot, hole, maxRadius, finish]);

  const size = rect.width;

  return (
    <div className="fixed inset-0 z-[9999] cursor-pointer" aria-hidden="true" onClick={finish}>
      {/* Curtain: the frozen sign-in screen, with a growing hole */}
      <motion.div
        className="si-snapshot absolute inset-0 overflow-hidden"
        style={{ maskImage: mask, WebkitMaskImage: mask }}
      >
        <div
          ref={snapshotHost}
          className="absolute inset-x-0"
          style={{ top: -window.scrollY, left: -window.scrollX }}
        />
      </motion.div>

      {/* The avatar, drawn on top of where it was */}
      <motion.div
        className="absolute"
        style={{ left: rect.left, top: rect.top, width: size, height: size }}
        animate={{ scale: [1, 0.94, 1.08, 1, 1.18], opacity: [1, 1, 1, 1, 0] }}
        transition={{ duration: 1.85, times: [0, 0.08, 0.3, 0.62, 1], ease: 'easeInOut' }}
      >
        {/* Shock waves */}
        {[0.38, 0.55].map((delay) => (
          <motion.span
            key={delay}
            className="absolute inset-0 rounded-full border-2 border-emerald-400"
            initial={{ scale: 1, opacity: 0 }}
            animate={{ scale: 2.6, opacity: [0, 0.7, 0] }}
            transition={{ delay, duration: 0.9, ease: 'easeOut' }}
          />
        ))}

        {/* Sparks */}
        {PARTICLES.map((p, i) => (
          <motion.span
            key={i}
            className="absolute rounded-full"
            style={{
              left: size / 2 - p.size / 2,
              top: size / 2 - p.size / 2,
              width: p.size,
              height: p.size,
              background: p.color,
              boxShadow: `0 0 10px ${p.color}`,
            }}
            initial={{ x: 0, y: 0, opacity: 0, scale: 0.4 }}
            animate={{ x: p.x, y: p.y, opacity: [0, 1, 0], scale: [0.4, 1, 0.6] }}
            transition={{ delay: 0.36 + (i % 4) * 0.025, duration: 0.85, ease: EASE_OUT }}
          />
        ))}

        {/* Ring: brand colours, then green when it opens */}
        <span className="si-logo absolute inset-0" style={{ animationDuration: '1.2s' }}>
          <span className="rounded-full bg-white p-[3px]">
            <span className="si-avatar grid size-16 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-indigo-500 via-primary to-violet-600 text-white">
              <motion.span
                className="relative grid place-items-center"
                animate={{ y: [0, 2, -4, 0] }}
                transition={{ delay: 0.35, duration: 0.6, ease: EASE_OUT }}
              >
                <UserRound className="size-9" strokeWidth={1.75} />
              </motion.span>
            </span>
          </span>
        </span>
        <motion.span
          className="si-unlock-ring pointer-events-none absolute inset-0 rounded-full"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.34, duration: 0.3 }}
        />

        {/* The padlock: the shackle lifts and swings open, then the body turns green */}
        <motion.span
          className="absolute -bottom-0.5 -right-0.5 grid size-6 place-items-center rounded-full bg-white shadow-md ring-2 ring-white"
          animate={{ scale: [1, 0.85, 1.35, 1.1] }}
          transition={{ duration: 0.7, times: [0, 0.2, 0.6, 1], ease: EASE_OUT }}
        >
          <motion.svg
            viewBox="0 0 24 24"
            className="size-3.5 overflow-visible"
            fill="none"
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ color: '#6e4848' }}
            animate={{ color: '#059669' }}
            transition={{ delay: 0.34, duration: 0.25 }}
            stroke="currentColor"
          >
            <motion.path
              d="M7 11V7a5 5 0 0 1 10 0v4"
              // The right leg slides out of the body (an open padlock) as the shackle springs up
              initial={{ pathLength: 1, y: 0 }}
              animate={{ pathLength: [1, 1, 0.8], y: [0, -2, -1] }}
              transition={{ delay: 0.1, duration: 0.45, times: [0, 0.35, 1], ease: EASE_OUT }}
            />
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <motion.circle
              cx="12"
              cy="16.5"
              r="1.5"
              fill="currentColor"
              stroke="none"
              initial={{ scale: 1 }}
              animate={{ scale: [1, 1.6, 1] }}
              transition={{ delay: 0.3, duration: 0.35 }}
            />
          </motion.svg>
        </motion.span>
      </motion.div>

      {/* "Unlocked" pill under the avatar */}
      <motion.div
        className="absolute flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-200/80 bg-white/90 px-3.5 py-1.5 text-sm font-semibold text-emerald-700 shadow-lg shadow-emerald-500/15 backdrop-blur"
        style={{ left: cx, top: rect.bottom + 14 }}
        initial={{ opacity: 0, y: 8, scale: 0.92 }}
        animate={{ opacity: [0, 1, 1, 0], y: [8, 0, 0, -6], scale: [0.92, 1, 1, 0.98] }}
        transition={{ delay: 0.55, duration: 1.3, times: [0, 0.25, 0.75, 1], ease: EASE_OUT }}
      >
        <span className="grid size-4 place-items-center rounded-full bg-emerald-500 text-white">
          <Check className="size-3" strokeWidth={3} />
        </span>
        {firstName ? `${message} · Hi, ${firstName}` : message}
      </motion.div>
    </div>
  );
}
