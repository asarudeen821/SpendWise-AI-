import { useQuery } from '@tanstack/react-query';
import { Copy, UserMinus, UsersRound } from 'lucide-react';
import { getOnboardingResults, onboardingKeys } from '@/api/onboarding';
import { getTopIdeas, type Idea } from '@/api/recommendations';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatINR } from '@/lib/formatINR';
import { SavingsCategoryCard } from './SavingsCategoryCard';
import { SavingsHero } from './SavingsHero';
import { LoadError, SkeletonBlock } from './shared';
import { StepFooter } from './StepFooter';
import { StepHeader } from './StepHeader';

interface ResultsStepProps {
  companyId: string;
  onBack: () => void;
  /** Back to step 2, from the "nothing found" state. */
  onBringData: () => void;
  onFinish: () => void;
  finishing: boolean;
}

const count = (n: number) => n.toLocaleString('en-IN');
const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;

/** Step 4 · "Here's what we found". */
export function ResultsStep({
  companyId,
  onBack,
  onBringData,
  onFinish,
  finishing,
}: ResultsStepProps) {
  const summary = useQuery({
    queryKey: onboardingKeys.results(companyId),
    queryFn: getOnboardingResults,
  });
  const data = summary.data;
  const empty = data !== undefined && data.appsChecked === 0;
  const top = useQuery({
    queryKey: [...onboardingKeys.results(companyId), 'top-ideas'],
    queryFn: () => getTopIdeas(3),
    enabled: data !== undefined && !empty,
  });

  const subtitle =
    data && !empty ? (
      <>
        We checked{' '}
        <strong className="text-primary">{plural(data.appsChecked, 'app', 'apps')}</strong> and{' '}
        <strong className="text-primary">{plural(data.seatsChecked, 'seat', 'seats')}</strong>.
      </>
    ) : (
      'Your first savings, based on the data you brought in.'
    );

  return (
    <div>
      <StepHeader
        step={4}
        title="Here's what we found"
        subtitle={subtitle}
        documentTitle="Your first savings"
      />

      <div className="mt-8">
        {summary.isPending ? (
          <ResultsSkeleton />
        ) : summary.isError ? (
          <LoadError
            message="We couldn't load your results."
            onRetry={() => void summary.refetch()}
          />
        ) : !data || empty ? (
          <Card className="grid justify-items-start gap-3 p-6">
            <h2 className="font-heading text-lg font-semibold">
              Add your software data to see savings
            </h2>
            <p className="text-sm text-muted-foreground">
              Upload your subscriptions file or load the sample company, and we'll show where you
              can save.
            </p>
            <Button type="button" onClick={onBringData}>
              Bring in your data
            </Button>
          </Card>
        ) : (
          <div className="grid gap-4">
            <SavingsHero
              yearlySavingsInr={data.yearlySavingsInr}
              yearlySpendInr={data.yearlySpendInr}
              changeCount={data.changeCount}
            />
            <div className="grid gap-4 sm:grid-cols-3">
              <SavingsCategoryCard
                icon={UsersRound}
                title="Seats nobody uses"
                value={`${plural(data.unusedSeats.count, 'seat', 'seats')} · ${formatINR(data.unusedSeats.savingsInr)}`}
              />
              <SavingsCategoryCard
                icon={Copy}
                title="Tools that do the same job"
                value={`${plural(data.overlaps.count, 'overlap', 'overlaps')} · ${formatINR(data.overlaps.savingsInr)}`}
              />
              <SavingsCategoryCard
                icon={UserMinus}
                title="People who have left"
                value={`${plural(data.leavers.count, 'seat', 'seats')} · ${formatINR(data.leavers.savingsInr)}`}
              />
            </div>
            <TopIdeas pending={top.isPending} ideas={top.data ?? []} />
          </div>
        )}
      </div>

      <StepFooter onBack={onBack} disabled={finishing}>
        <Button
          type="button"
          onClick={onFinish}
          disabled={finishing || summary.isPending}
          className="w-full sm:w-auto"
        >
          {finishing ? 'Finishing…' : 'See all savings ideas'}
        </Button>
      </StepFooter>
    </div>
  );
}

function TopIdeas({ pending, ideas }: { pending: boolean; ideas: Idea[] }) {
  if (!pending && ideas.length === 0) return null;
  return (
    <section aria-labelledby="top-ideas-title" className="grid gap-3">
      <h2 id="top-ideas-title" className="font-heading text-lg font-semibold">
        Your top savings ideas
      </h2>
      {pending ? (
        <div className="grid gap-2" aria-busy="true">
          <span className="sr-only">Loading your top ideas…</span>
          {[0, 1, 2].map((n) => (
            <SkeletonBlock key={n} className="h-14 w-full" />
          ))}
        </div>
      ) : (
        <ol className="grid gap-2">
          {ideas.map((idea) => (
            <li key={idea.id}>
              <Card className="flex flex-wrap items-center justify-between gap-2 p-4">
                <div className="min-w-0">
                  <p className="font-medium">{idea.title}</p>
                  <p className="text-sm text-muted-foreground">{idea.app}</p>
                </div>
                <p className="shrink-0 font-semibold text-success">
                  {formatINR(idea.saving)} a year
                </p>
              </Card>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function ResultsSkeleton() {
  return (
    <div className="grid gap-4" aria-busy="true">
      <span className="sr-only">Loading your results…</span>
      <div className="grid gap-3 rounded-card bg-brand-navy/90 p-6 sm:p-8" aria-hidden="true">
        <span className="h-3 w-40 animate-pulse rounded-md bg-white/20 motion-reduce:animate-none" />
        <span className="h-12 w-48 animate-pulse rounded-md bg-white/20 motion-reduce:animate-none" />
        <span className="h-3 w-3/4 animate-pulse rounded-md bg-white/20 motion-reduce:animate-none" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((n) => (
          <Card key={n} className="grid gap-3 p-4">
            <SkeletonBlock className="size-9 rounded-lg" />
            <SkeletonBlock className="h-3 w-3/4" />
            <SkeletonBlock className="h-5 w-1/2" />
          </Card>
        ))}
      </div>
    </div>
  );
}
