import { Link, useOutletContext } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import type { UsagePeriod } from '@/api/usage';
import { EmptyState } from '@/components/common/EmptyState';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PeakChart } from '@/components/ui/peak-chart';
import { AppUsageCard } from '@/components/usage/AppUsageCard';
import { SeatsTrendCard } from '@/components/usage/SeatsTrendCard';
import { TeamUsageCard } from '@/components/usage/TeamUsageCard';
import { UsageKpiStrip, UsageKpiStripSkeleton } from '@/components/usage/UsageKpiStrip';
import { UsageToolbar } from '@/components/usage/UsageToolbar';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { useUsageApps, useUsageByTeam, useUsageSummary, useUsageTrend } from '@/hooks/useUsage';
import { useUsageParams } from '@/hooks/useUsageParams';
import { paths } from '@/lib/paths';

/** The board shows four apps in each list. */
const LIST_SIZE = 4;

const PERIOD_TO_LABEL: Record<UsagePeriod, string> = {
  '30d': '90 days',
  '90d': '90 days',
  '6m': '6 months',
  '12m': '12 months',
};

const LABEL_TO_PERIOD: Record<string, UsagePeriod> = {
  '90 days': '90d',
  '6 months': '6m',
  '12 months': '12m',
};

/** /m/:merchantSlug/usage: how much the software is really used, over time, by team and by app. */
export default function Usage() {
  const company = useOutletContext<Membership>();
  useDocumentTitle(`Usage analytics · ${company.name}`);
  const isDesktop = useIsDesktop();
  const { query, update, clearFilters, filtered } = useUsageParams();

  const summary = useUsageSummary(query);
  const trend = useUsageTrend(query);
  const teams = useUsageByTeam(query);
  const most = useUsageApps(query, 'desc', LIST_SIZE);
  const least = useUsageApps(query, 'asc', LIST_SIZE);

  const noUsage = (t = trend.data) => t !== undefined && t.points.every((p) => p.activeSeats === 0);
  // Nothing recorded at all for this company: one clear next step instead of empty charts
  const neverUsed = !filtered && summary.data?.kpis.peopleActive === 0 && noUsage();
  const nothingMatches = filtered && noUsage() && summary.data?.kpis.peopleActive === 0;

  const trendPoints = trend.data?.points ?? [];
  const firstPct = trendPoints[0]?.seatsUsedPct ?? 0;
  const lastPct = trendPoints[trendPoints.length - 1]?.seatsUsedPct ?? 0;
  const headlinePct = summary.data?.kpis.seatsUsedPct ?? lastPct;
  const targetPct = trend.data?.target ?? summary.data?.kpis.target ?? 85;
  const showPeakChart = !trend.isPending && !trend.isError && trendPoints.length > 0;

  return (
    <div className="grid gap-5">
      <header className="max-w-3xl">
        <h1 className="font-heading text-[28px] font-semibold leading-tight">Usage analytics</h1>
        <p className="mt-1 text-muted-foreground">
          How much your software is really used, over time, by team and by app. Use it to spot what
          to cut and what to grow.
        </p>
      </header>

      <UsageToolbar query={query} teams={teams.data?.items} update={update} />

      {summary.data ? (
        <UsageKpiStrip kpis={summary.data.kpis} />
      ) : summary.isError ? (
        <InlineError
          message="We couldn't load the usage totals."
          onRetry={() => void summary.refetch()}
        />
      ) : (
        <UsageKpiStripSkeleton />
      )}

      {neverUsed ? (
        <Card>
          <EmptyState
            className="py-12"
            title="No usage data yet"
            body="Connect Microsoft 365 or Google Workspace and we'll show who uses which app, every day."
            action={
              <Button asChild>
                <Link to={paths.companyPage(company.slug, 'integrations')}>
                  Connect Microsoft 365
                </Link>
              </Button>
            }
          />
        </Card>
      ) : nothingMatches ? (
        <Card>
          <EmptyState
            className="py-12"
            title="No usage for this team or app"
            body="Try another team or search, or see the whole company."
            action={
              <Button variant="outline" onClick={clearFilters}>
                Show all teams
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div
            className={
              showPeakChart
                ? 'grid items-stretch gap-5 xl:grid-cols-[minmax(0,1fr)_356px]'
                : 'grid gap-5'
            }
          >
            <SeatsTrendCard
              period={query.period}
              trend={trend.data}
              loading={trend.isPending}
              error={trend.isError && !trend.data}
              onRetry={() => void trend.refetch()}
              busy={trend.isFetching}
            />
            {showPeakChart && (
              <div
                aria-hidden="true"
                className="flex items-center justify-center overflow-hidden rounded-[22px] border border-[rgba(230,180,170,0.14)] bg-[#150d10] p-3 shadow-xl sm:p-4"
              >
                <PeakChart
                  width={isDesktop ? 308 : 272}
                  data={trendPoints.map((p) => p.seatsUsedPct)}
                  labels={trendPoints.map((p) => p.label)}
                  value={headlinePct}
                  valueSuffix="%"
                  title="Seats in use"
                  caption={
                    summary.data
                      ? `Target ${targetPct}% · ${summary.data.kpis.peopleActive.toLocaleString('en-IN')} active people`
                      : `Target ${targetPct}%`
                  }
                  updatedText="Live usage"
                  trend={lastPct >= firstPct ? 'up' : 'down'}
                  accent={headlinePct >= targetPct ? '#2ec99a' : '#c98078'}
                  periods={['90 days', '6 months', '12 months']}
                  period={PERIOD_TO_LABEL[query.period]}
                  onPeriodChange={(label) => {
                    const next = LABEL_TO_PERIOD[label];
                    if (next) update({ period: next });
                  }}
                  formatValue={(v) => `${Math.round(v)}%`}
                />
              </div>
            )}
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <TeamUsageCard
              teams={teams.data?.items}
              selected={query.dept}
              onSelect={(dept) => update({ dept })}
              loading={teams.isPending}
              error={teams.isError && !teams.data}
              onRetry={() => void teams.refetch()}
              busy={teams.isFetching}
            />
            <div className="grid content-start gap-5">
              <AppUsageCard
                kind="most"
                apps={most.data?.items}
                slug={company.slug}
                loading={most.isPending}
                error={most.isError && !most.data}
                onRetry={() => void most.refetch()}
                busy={most.isFetching}
              />
              <AppUsageCard
                kind="least"
                apps={least.data?.items}
                slug={company.slug}
                loading={least.isPending}
                error={least.isError && !least.data}
                onRetry={() => void least.refetch()}
                busy={least.isFetching}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
