import { Sparkles } from 'lucide-react';
import { motion, MotionConfig, useReducedMotion } from 'framer-motion';
import '@/styles/overview.css';
import { Link, useOutletContext } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import { BigQuestions } from '@/components/dashboard/BigQuestions';
import { SummarySkeleton } from '@/components/dashboard/DashboardSkeleton';
import { DASH_EASE } from '@/components/dashboard/dashMotion';
import { KpiCards } from '@/components/dashboard/KpiCards';
import { NextStepsSection } from '@/components/dashboard/NextStepsSection';
import { SavingsProgress } from '@/components/dashboard/SavingsProgress';
import { UrgentDecision } from '@/components/dashboard/UrgentDecision';
import { WasteBars } from '@/components/dashboard/WasteBars';
import { StarBorder } from '@/components/design/StarBorder';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useReadOnly } from '@/context/ReadOnlyContext';
import { useDashboardSummary, useNextSteps } from '@/hooks/useDashboard';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useSession } from '@/hooks/useSession';
import { formatRelative, greeting } from '@/lib/formatRelative';
import { paths } from '@/lib/paths';

/** Corbel RiseTitle: letters ride up out of a per-word mask. */
function RiseTitle({ text }: { text: string }) {
  const reduce = useReducedMotion();
  if (reduce) {
    return <h1>{text}</h1>;
  }
  const words = text.split(' ');
  let n = 0;
  return (
    <h1 aria-label={text}>
      {words.map((w, wi) => (
        <span key={`${text}-${wi}`} aria-hidden="true">
          <span className="inline-block overflow-hidden pb-[0.08em] align-top -mb-[0.08em]">
            {[...w].map((c, ci) => {
              const d = n++ * 0.018;
              return (
                <motion.span
                  key={ci}
                  className="inline-block"
                  initial={{ y: '110%' }}
                  animate={{ y: 0 }}
                  transition={{ duration: 0.75, ease: DASH_EASE, delay: d }}
                >
                  {c}
                </motion.span>
              );
            })}
          </span>
          {wi < words.length - 1 ? ' ' : null}
        </span>
      ))}
    </h1>
  );
}

/** /m/:merchantSlug/overview: the company home page. */
export default function Overview() {
  const company = useOutletContext<Membership>();
  const { user } = useSession();
  useDocumentTitle(`Overview · ${company.name}`);

  const summary = useDashboardSummary();
  const nextSteps = useNextSteps();
  const firstName = user?.name.split(' ')[0] ?? '';
  const data = summary.data;
  const headingText = `${greeting()}${firstName ? `, ${firstName}` : ''}`;
  // Staff viewing read-only can't ask (that writes a conversation) or upload
  const readOnly = useReadOnly();

  return (
    // sw-dash + sw-overview: Corbel-inspired glass dashboard scoped to Overview
    <MotionConfig reducedMotion="user">
      <div className="sw-dash sw-overview relative isolate grid gap-4">
        <div aria-hidden="true" className="sw-dash-mesh">
          <i />
          <i />
          <i />
        </div>
        <header className="sw-head sw-dash-head">
          <div>
            <RiseTitle text={headingText} />
            <p className="sw-live-pill mt-2">
              <span aria-hidden="true" className="sw-live-dot" />
              <span>
                {company.name}
                {data && (
                  <>
                    {' '}
                    · Last synced {formatRelative(data.lastSyncedAt)}
                    {data.isSample && ' · sample data'}
                  </>
                )}
              </span>
            </p>
          </div>
          {!readOnly && (
            <StarBorder>
              <Button asChild className="rounded-full bg-brand-navy hover:bg-brand-navy/90">
                <Link
                  to={paths.companyPage(company.slug, 'ask')}
                  title="Shortcut: Alt + Space"
                  aria-keyshortcuts="Alt+Space"
                >
                  <Sparkles aria-hidden="true" />
                  Ask SpendWise
                </Link>
              </Button>
            </StarBorder>
          )}
        </header>

        {!data && summary.isPending ? (
          <SummarySkeleton />
        ) : !data ? (
          <InlineError
            message="We couldn't load your overview."
            onRetry={() => {
              void summary.refetch();
              void nextSteps.refetch();
            }}
          />
        ) : data.kpis.apps === 0 ? (
          <>
            <Card className="p-8 text-center">
              <h2 className="font-heading text-xl font-semibold">No subscriptions yet</h2>
              <p className="mx-auto mt-1 max-w-sm text-muted-foreground">
                Upload your subscriptions and we'll show where your money goes and what you can
                save.
              </p>
              {!readOnly && (
                <Button asChild className="mt-4">
                  <Link to={paths.companyPage(company.slug, 'subscriptions')}>
                    Upload subscriptions
                  </Link>
                </Button>
              )}
            </Card>
            <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
              <NextStepsSection
                slug={company.slug}
                role={company.role}
                data={nextSteps.data}
                isPending={nextSteps.isPending}
                isError={nextSteps.isError}
                onRetry={() => void nextSteps.refetch()}
              />
            </div>
          </>
        ) : (
          <>
            <UrgentDecision steps={nextSteps.data?.steps} slug={company.slug} role={company.role} />
            <KpiCards summary={data} slug={company.slug} />
            <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
              <NextStepsSection
                slug={company.slug}
                role={company.role}
                data={nextSteps.data}
                isPending={nextSteps.isPending}
                isError={nextSteps.isError}
                onRetry={() => void nextSteps.refetch()}
              />
            </div>
            <WasteBars rows={data.waste} slug={company.slug} />
            <SavingsProgress summary={data} slug={company.slug} />
            <BigQuestions summary={data} slug={company.slug} />
          </>
        )}
      </div>
    </MotionConfig>
  );
}
