import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Slow-moving colour behind the sign-in and sign-up brand panel. Decorative only. */
export function AuroraBackground({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn('sw-bg', className)}>
      <div className="sw-aurora">
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}

/** Dot grid with a light sweeping across, behind the Help hero. Decorative only. */
export function DotGridBackground({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn('sw-bg', className)}>
      <div className="sw-dotgrid" />
    </div>
  );
}

interface ParticlesProps {
  count?: number;
  colors?: string[];
  className?: string;
}

/** Soft drifting dots behind the empty Ask SpendWise screen. Still when motion is reduced. */
export function ParticlesBackground({
  count = 90,
  colors = ['#8C5F4F', '#9E6752'],
  className,
}: ParticlesProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext?.('2d');
    if (!canvas || !ctx) return;
    const still = reducedMotion() || typeof requestAnimationFrame !== 'function';
    const dots = Array.from({ length: count }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      r: 1 + Math.random() * 2.5,
      vx: (Math.random() - 0.5) * 0.0006,
      vy: (Math.random() - 0.5) * 0.0006,
      c: colors[i % colors.length] ?? '#8C5F4F',
      a: 0.25 + Math.random() * 0.45,
    }));
    let frame = 0;
    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
      if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      for (const d of dots) {
        if (!still) {
          d.x = (d.x + d.vx + 1) % 1;
          d.y = (d.y + d.vy + 1) % 1;
        }
        ctx.globalAlpha = d.a;
        ctx.fillStyle = d.c;
        ctx.beginPath();
        ctx.arc(d.x * width, d.y * height, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!still) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [count, colors]);

  return (
    <div aria-hidden="true" className={cn('sw-bg', className)}>
      <canvas ref={ref} className="block size-full" />
    </div>
  );
}

/** Quiet flowing lines behind the Signed out screen. Decorative only. */
export function ThreadsBackground({ className }: { className?: string }) {
  const lines = Array.from({ length: 9 }, (_, i) => i);
  return (
    <div aria-hidden="true" className={cn('sw-bg', className)}>
      <svg className="sw-threads" viewBox="0 0 1200 600" preserveAspectRatio="none">
        {lines.map((i) => {
          const y = 230 + i * 16;
          const a = 40 + i * 9;
          return (
            <path
              key={i}
              d={`M0 ${y} C 200 ${y - a}, 400 ${y + a}, 600 ${y} S 1000 ${y - a}, 1200 ${y} S 1600 ${y + a}, 1800 ${y} S 2200 ${y - a}, 2400 ${y}`}
              fill="none"
              stroke="#8C5F4F"
              strokeOpacity={0.12 + i * 0.025}
              strokeWidth={1.2}
            />
          );
        })}
      </svg>
    </div>
  );
}
