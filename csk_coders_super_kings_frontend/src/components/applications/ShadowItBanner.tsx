import type { ApplicationKpis } from '@/api/applications';
import { Button } from '@/components/ui/button';
import { formatLakhShort } from '@/lib/formatINR';

/** Shown while apps are used without approval: how many, what they cost, and "Review them". */
export function ShadowItBanner({
  kpis,
  onReview,
}: {
  kpis: ApplicationKpis;
  onReview: () => void;
}) {
  const count = kpis.notApproved;
  if (count === 0) return null;
  return (
    <section
      aria-labelledby="shadow-it-title"
      className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-warning/30 bg-warning-soft px-5 py-4"
    >
      <div className="min-w-0 max-w-3xl">
        <h2 id="shadow-it-title" className="font-semibold text-warning">
          {count} {count === 1 ? 'app is' : 'apps are'} used without approval (shadow IT)
        </h2>
        <p className="mt-1 text-sm">
          Paid on company cards or used with work Google sign-in. They cost about{' '}
          {formatLakhShort(kpis.notApprovedYearlySpend.value)} a year and company data may sit in
          personal accounts.
          {kpis.foundThisMonth > 0 && (
            <span className="text-muted-foreground"> {kpis.foundThisMonth} found this month.</span>
          )}
        </p>
      </div>
      <Button className="bg-warning text-white hover:bg-warning/90" onClick={onReview}>
        Review them
      </Button>
    </section>
  );
}
