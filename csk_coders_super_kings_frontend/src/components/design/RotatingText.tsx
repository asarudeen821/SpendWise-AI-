import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Redesign "RotatingText": one value line at a time, changing every few seconds.
 * Screen readers get the whole list once; with reduced motion the first line stays.
 */
export function RotatingText({
  texts,
  intervalMs = 2600,
  className,
}: {
  texts: string[];
  intervalMs?: number;
  className?: string;
}) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (texts.length < 2 || reducedMotion()) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % texts.length), intervalMs);
    return () => clearInterval(id);
  }, [texts.length, intervalMs]);

  return (
    <>
      <span className="sr-only">{texts.join(', ')}</span>
      <span
        aria-hidden="true"
        key={index}
        className={cn(
          'sw-fade inline-block rounded-lg bg-white px-2.5 py-0.5 font-bold text-brand-navy',
          className,
        )}
      >
        {texts[index]}
      </span>
    </>
  );
}
