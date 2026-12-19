import { useCountUp } from '@/hooks/useCountUp';

interface CountUpProps {
  /** The number to count up to. */
  value: number;
  /** Turns the running number into text, e.g. formatINR. Defaults to Indian digit grouping. */
  format?: (n: number) => string;
  durationMs?: number;
}

/**
 * Redesign "CountUp": a figure counts up when it first shows. Screen readers and reduced
 * motion get the final figure straight away.
 */
export function CountUp({
  value,
  format = (n) => n.toLocaleString('en-IN'),
  durationMs,
}: CountUpProps) {
  const shown = useCountUp(value, durationMs);
  return (
    <>
      <span aria-hidden="true">{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
