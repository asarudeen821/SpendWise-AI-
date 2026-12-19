import { useCountUp } from '@/hooks/useCountUp';
import { formatINR } from '@/lib/formatINR';

interface SavingsHeroProps {
  yearlySavingsInr: number;
  yearlySpendInr: number;
  changeCount: number;
}

/** "You could save every year ₹38.6 L". Screen readers get the final number, never the moving one. */
export function SavingsHero({ yearlySavingsInr, yearlySpendInr, changeCount }: SavingsHeroProps) {
  const shown = useCountUp(yearlySavingsInr);
  const share = yearlySpendInr > 0 ? (yearlySavingsInr / yearlySpendInr) * 100 : 0;

  return (
    <section className="rounded-card bg-brand-navy p-6 text-white sm:p-8">
      <h2 className="text-sm font-medium text-white/80">You could save every year</h2>
      <p className="mt-2 font-heading text-[44px] font-bold leading-none tabular-nums sm:text-[56px]">
        <span aria-hidden="true">{formatINR(shown)}</span>
        <span className="sr-only">{formatINR(yearlySavingsInr)}</span>
      </p>
      <p className="mt-4 text-sm text-white/85">
        That's {share.toFixed(1)}% of your {formatINR(yearlySpendInr)} software spend, across{' '}
        {changeCount} {changeCount === 1 ? 'change' : 'changes'}.
      </p>
    </section>
  );
}
