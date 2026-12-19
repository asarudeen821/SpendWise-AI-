import { m, useSpring, useTransform } from 'framer-motion';
import { ArrowRight, Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '@/components/common/Logo';
import { RotatingText } from '@/components/design/RotatingText';
import type { BrandContent } from './brandContent';
import { useParentPointer } from './useParentPointer';

/**
 * Left side of the Sign in page, in the style of a cinematic hero banner: a planet horizon at
 * night, a glass bar with the logo, an animated "New" badge, a headline with a serif second
 * line, glass feature chips and a row of apps people track. Every block fades and slides in.
 * Used by Sign in and Sign up (through AuthScene). Under 1024px only the logo bar shows.
 */

const EASE = [0.22, 1, 0.36, 1] as const;

/** Apps people track in SpendWise (names only, not their logos). */
const APPS = ['Slack', 'Figma', 'Notion', 'Salesforce', 'Zoom', 'Google Workspace'];

/** fadeSlideIn: rises a little out of a blur, one block after another. */
function FadeSlideIn({
  children,
  delay,
  className,
}: {
  children: ReactNode;
  delay: number;
  className?: string;
}) {
  return (
    <m.div
      className={className}
      initial={{ opacity: 0, y: 18, filter: 'blur(6px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      transition={{ delay, duration: 0.8, ease: EASE }}
    >
      {children}
    </m.div>
  );
}

export interface SignInHeroProps {
  content: BrandContent;
  /** The link in the glass bar (to the other page: sign up from sign in, and back). */
  navLink: { to: string; label: string };
  /** Text of the badge above the headline. */
  badge: string;
  /**
   * Where the headline's serif line starts, e.g. "in about 10 minutes." (Sign up). Without it,
   * a two-sentence headline is split after the first sentence (Sign in).
   */
  serifFrom?: string;
}

/** Bold line and serif line of the headline. */
function splitHeadline(headline: string, serifFrom?: string): [string, string] {
  const at = serifFrom ? headline.lastIndexOf(serifFrom) : -1;
  if (at > 0) return [headline.slice(0, at).trim(), headline.slice(at)];
  const split = headline.indexOf('. ');
  if (split === -1) return [headline, ''];
  return [headline.slice(0, split + 1), headline.slice(split + 2)];
}

export function SignInHero({ content, navLink, badge, serifFrom }: SignInHeroProps) {
  const { ref, nx, ny } = useParentPointer();
  const spring = { stiffness: 50, damping: 18 };
  // The planet drifts against the mouse, the stars a little less: depth without moving the text
  const planetX = useSpring(
    useTransform(nx, (v) => v * -26),
    spring,
  );
  const planetY = useSpring(
    useTransform(ny, (v) => v * -14),
    spring,
  );
  const starsX = useSpring(
    useTransform(nx, (v) => v * -10),
    spring,
  );
  const starsY = useSpring(
    useTransform(ny, (v) => v * -6),
    spring,
  );

  // "Every software subscription." / "One clear view."  (a single sentence stays on one line)
  const [lineOne, lineTwo] = splitHeadline(content.headline, serifFrom);

  return (
    <aside className="si-hero relative isolate flex flex-col overflow-hidden px-5 py-4 text-white sm:px-8 lg:px-10 lg:py-5 xl:px-12 xl:py-8">
      {/* Cinematic background */}
      <div ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="si-hero-sky" />
        <m.div className="absolute inset-0 hidden lg:block" style={{ x: starsX, y: starsY }}>
          {Array.from({ length: 34 }, (_, i) => (
            <span
              key={i}
              className="si-star"
              style={{
                left: `${(i * 41.9) % 100}%`,
                top: `${(i * 23.7) % 70}%`,
                width: i % 6 === 0 ? 2.5 : 1.5,
                height: i % 6 === 0 ? 2.5 : 1.5,
                animationDelay: `${(i % 8) * 0.55}s`,
                animationDuration: `${3 + (i % 4)}s`,
              }}
            />
          ))}
        </m.div>
        <m.div className="si-planet-wrap hidden lg:block" style={{ x: planetX, y: planetY }}>
          <div className="si-planet" />
        </m.div>
        <div className="si-hero-vignette" />
      </div>

      {/* Glass bar */}
      <FadeSlideIn delay={0.05}>
        <div className="si-hero-glass flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 lg:px-5 lg:py-3">
          <Logo tone="light" />
          <Link
            to={navLink.to}
            className="group hidden items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white ring-1 ring-white/15 transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:inline-flex"
          >
            {navLink.label}
            <ArrowRight
              className="size-3.5 transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </Link>
        </div>
      </FadeSlideIn>

      <div className="my-auto hidden py-4 lg:block xl:py-8">
        {/* Animated badge */}
        <FadeSlideIn delay={0.2}>
          <span className="si-badge inline-flex items-center gap-2 rounded-full py-1 pl-1 pr-3.5 text-xs font-medium text-indigo-100">
            {/* A live dot that ripples: something new has arrived */}
            <m.span
              className="si-new-chip grid size-5 place-items-center rounded-full"
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.55, type: 'spring', stiffness: 520, damping: 20 }}
            >
              <span className="relative flex size-1.5" aria-hidden="true">
                <span className="si-new-ping absolute inline-flex size-full rounded-full bg-emerald-400" />
                <span className="relative inline-flex size-1.5 rounded-full bg-emerald-400" />
              </span>
            </m.span>
            {badge}
          </span>
        </FadeSlideIn>

        {/* Headline: read as one sentence; shown as a bold line and a serif line */}
        <FadeSlideIn delay={0.35} className="mt-6">
          <p className="sr-only">{content.headline}</p>
          <p aria-hidden="true" className="max-w-[36rem] leading-[1.05]">
            <span className="block font-heading text-[40px] font-bold tracking-tight [text-wrap:balance] xl:text-[46px]">
              {lineOne}
            </span>
            {lineTwo && (
              <span className="si-serif si-hero-gradient mt-1 block text-[46px] italic xl:text-[54px]">
                {lineTwo}
              </span>
            )}
          </p>
        </FadeSlideIn>

        <FadeSlideIn delay={0.5}>
          <p className="mt-5 flex flex-wrap items-center gap-2 text-base text-indigo-100">
            SpendWise helps you <RotatingText texts={content.rotating} />
          </p>
        </FadeSlideIn>

        {content.listStyle === 'steps' ? (
          /* Glass steps: number, title, detail */
          <ol className="mt-7 grid max-w-md gap-2.5">
            {content.items.map((item, i) => (
              <m.li
                key={item.title}
                className="si-hero-glass flex items-start gap-3 rounded-2xl px-3.5 py-2.5"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.65 + i * 0.1, duration: 0.6, ease: EASE }}
              >
                <span
                  className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-gradient-to-br from-indigo-400 to-violet-500 text-xs font-bold text-white shadow-md shadow-indigo-900/40"
                  aria-hidden="true"
                >
                  {i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-white">{item.title}</span>
                  {item.detail && (
                    <span className="block text-xs text-indigo-200/90">{item.detail}</span>
                  )}
                </span>
              </m.li>
            ))}
          </ol>
        ) : (
          /* Glass chips */
          <ul className="mt-7 flex max-w-xl flex-wrap gap-2.5">
            {content.items.map((item, i) => (
              <m.li
                key={item.title}
                className="si-hero-glass flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3.5 text-[13px] text-indigo-50"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.65 + i * 0.1, duration: 0.6, ease: EASE }}
              >
                <span className="grid size-5 place-items-center rounded-full bg-emerald-400/20 text-emerald-300">
                  <Check className="size-3" strokeWidth={3} aria-hidden="true" />
                </span>
                {item.title}
              </m.li>
            ))}
          </ul>
        )}
      </div>

      {/* Apps people track */}
      <div className="si-hero-apps hidden lg:block">
        <FadeSlideIn delay={0.9}>
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-indigo-200 [text-shadow:0_1px_10px_rgba(22, 23, 30,0.95)]">
            Track every subscription your teams use
          </p>
        </FadeSlideIn>
        <ul className="mt-3 grid max-w-xl grid-cols-3 gap-2">
          {APPS.map((app, i) => (
            <m.li
              key={app}
              className="si-hero-glass rounded-xl px-3 py-2.5 text-center text-sm font-semibold text-white/75 transition-colors hover:text-white"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 1 + i * 0.07, duration: 0.55, ease: EASE }}
            >
              {app}
            </m.li>
          ))}
        </ul>
        <FadeSlideIn delay={1.4}>
          <p className="mt-5 text-xs text-indigo-300">{content.footer}</p>
        </FadeSlideIn>
      </div>
    </aside>
  );
}
