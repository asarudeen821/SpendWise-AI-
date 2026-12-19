import { m, useMotionTemplate, useSpring } from 'framer-motion';
import { useParentPointer } from './useParentPointer';

/**
 * Background behind the Sign in card (src/pages/SignIn.tsx): "every subscription flowing into
 * one clear view". Fine beams run in from both edges and meet behind the card, with light pulses
 * travelling along them; a dot grid lights up around the mouse. Decoration only: hidden from
 * screen readers, never catches clicks, and the pulses stop for people who ask for less motion.
 */

/** Beams in a 100 x 100 box that is stretched over the page; all of them end behind the card. */
const BEAMS = [
  { d: 'M0 10 C 24 10, 30 50, 50 50', color: '#c49a92', delay: 0, duration: 5.2 },
  { d: 'M0 34 C 20 34, 30 50, 50 50', color: '#fed7a5', delay: 1.6, duration: 4.6 },
  { d: 'M0 66 C 20 66, 30 50, 50 50', color: '#c98e74', delay: 0.8, duration: 5.6 },
  { d: 'M0 90 C 24 90, 32 50, 50 50', color: '#34d399', delay: 2.6, duration: 6 },
  { d: 'M100 16 C 76 16, 70 50, 50 50', color: '#e8b9a0', delay: 1.1, duration: 5.4 },
  { d: 'M100 48 C 80 48, 70 50, 50 50', color: '#c49a92', delay: 3, duration: 4.8 },
  { d: 'M100 84 C 76 84, 68 50, 50 50', color: '#fed7a5', delay: 2, duration: 5.8 },
];

export function SignInBackdrop() {
  const { ref, x, y } = useParentPointer();
  const sx = useSpring(x, { stiffness: 140, damping: 22 });
  const sy = useSpring(y, { stiffness: 140, damping: 22 });
  // The brighter dots only show inside a soft circle round the mouse
  const reveal = useMotionTemplate`radial-gradient(240px circle at ${sx}px ${sy}px, #000 0%, transparent 75%)`;

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
    >
      <div className="si-dots" />
      <m.div
        className="si-dots si-dots--lit"
        style={{ maskImage: reveal, WebkitMaskImage: reveal }}
      />

      <svg className="si-beams" viewBox="0 0 100 100" preserveAspectRatio="none">
        {BEAMS.map((beam) => (
          <g key={beam.d}>
            <path d={beam.d} className="si-beam-track" vectorEffect="non-scaling-stroke" />
            <path
              d={beam.d}
              pathLength={100}
              className="si-beam-pulse"
              vectorEffect="non-scaling-stroke"
              style={{
                stroke: beam.color,
                animationDelay: `${beam.delay}s`,
                animationDuration: `${beam.duration}s`,
              }}
            />
          </g>
        ))}
      </svg>

      {/* Where the beams meet: a soft light behind the card */}
      <div className="si-beam-core" />
    </div>
  );
}
