import {
  domAnimation,
  LazyMotion,
  m,
  MotionConfig,
  useMotionTemplate,
  useReducedMotion,
  useSpring,
} from 'framer-motion';
import { Fragment, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useParentPointer } from './useParentPointer';

/**
 * Motion pieces for Sign in and Sign up (through AuthScene). They are decoration: none of them
 * touches the forms, their fields or what happens when you sign in or sign up.
 */

const EASE = [0.22, 1, 0.36, 1] as const;

/** framer-motion for the page, with the small animation bundle; respects "reduce motion". */
export function SignInMotionScope({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

/**
 * Words that come out of a blur one after another; the last one carries the brand gradient.
 * Only the text: put it inside a heading that keeps its own ref, focus and size.
 */
export function BlurInText({ text }: { text: string }) {
  const words = text.split(' ');
  return (
    <>
      {words.map((word, i) => (
        <Fragment key={`${word}-${i}`}>
          {i > 0 && ' '}
          <m.span
            className={cn('inline-block', i === words.length - 1 && 'si-gradient-word')}
            initial={{ opacity: 0, y: 10, filter: 'blur(8px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            transition={{ delay: 0.25 + i * 0.12, duration: 0.65, ease: EASE }}
          >
            {word}
          </m.span>
        </Fragment>
      ))}
    </>
  );
}

/** "Welcome back" on Sign in. */
export function BlurInHeading({ text, className }: { text: string; className?: string }) {
  return (
    <h1 className={className}>
      <BlurInText text={text} />
    </h1>
  );
}

/** A short fade-up for the lines under the heading. */
export function FadeUp({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <m.div
      className={className}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.55, ease: EASE }}
    >
      {children}
    </m.div>
  );
}

/** The card leans a little towards the mouse (never on touch, never with "reduce motion"). */
export function TiltCard({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  const spring = { stiffness: 160, damping: 20, mass: 0.6 };
  const rotateX = useSpring(0, spring);
  const rotateY = useSpring(0, spring);

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (reduce || e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    rotateY.set(((e.clientX - r.left) / r.width - 0.5) * 5);
    rotateX.set(-((e.clientY - r.top) / r.height - 0.5) * 5);
  };
  const reset = () => {
    rotateX.set(0);
    rotateY.set(0);
  };

  return (
    <div style={{ perspective: 1400 }}>
      <m.div
        className={cn('relative', className)}
        style={{ rotateX, rotateY }}
        onPointerMove={onPointerMove}
        onPointerLeave={reset}
      >
        {children}
      </m.div>
    </div>
  );
}

/** Soft light that follows the mouse across the right side of the page. */
export function StageGlow() {
  const { ref, x, y } = useParentPointer();
  const sx = useSpring(x, { stiffness: 120, damping: 24 });
  const sy = useSpring(y, { stiffness: 120, damping: 24 });
  const background = useMotionTemplate`radial-gradient(520px circle at ${sx}px ${sy}px, rgba(158, 103, 82, 0.24), transparent 70%)`;
  return (
    <m.div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10"
      style={{ background }}
    />
  );
}
