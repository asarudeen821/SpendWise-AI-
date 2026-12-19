import { useEffect, useRef } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/api/api';
import type { Membership } from '@/api/auth';
import { EmptyState } from '@/components/common/EmptyState';
import { InlineError } from '@/components/common/InlineError';
import { AlertsCard, AlertsSkeleton } from '@/components/reports/AlertsCard';
import { AnomaliesSection, AnomaliesSkeleton } from '@/components/reports/AnomaliesSection';
import { canCheckAnomalies, canManageAlerts, canManageReports } from '@/components/reports/labels';
import { PilotResults, PilotResultsSkeleton } from '@/components/reports/PilotResults';
import {
  ScheduledReportsCard,
  ScheduledReportsSkeleton,
} from '@/components/reports/ScheduledReportsCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { useAlerts, useAnomalies, usePilotReport, useScheduledReports } from '@/hooks/useReports';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';

/**
 * /m/:merchantSlug/reports: what the pilot changed, unusual bills and price changes,
 * the alerts the company sends, and the reports it gets by email.
 * Each part loads (and can fail) on its own, so one slow part never hides the rest.
 */
export default function Reports() {
  const company = useOutletContext<Membership>();
  useDocumentTitle(`Reports & alerts · ${company.name}`);
  const { user } = useSession();
  const desktop = useIsDesktop();

  const pilot = usePilotReport();
  const anomalies = useAnomalies();
  const alerts = useAlerts();
  const scheduled = useScheduledReports();

  // The bell's "See all" link lands on ?tab=notifications: bring the alerts into view once they load
  const [params] = useSearchParams();
  const toAlerts = params.get('tab') === 'notifications';
  const alertsRef = useRef<HTMLDivElement>(null);
  const alertsReady = Boolean(alerts.data || alerts.isError);
  useEffect(() => {
    const el = alertsRef.current;
    if (!toAlerts || !alertsReady || !el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView?.({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
  }, [toAlerts, alertsReady]);

  // A company that has not run a pilot gets a 404 for it: that is an empty state, not an error
  const noPilot = pilot.error instanceof ApiError && pilot.error.status === 404;

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="font-heading text-[28px] font-semibold leading-tight">
          Reports &amp; alerts
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          What the pilot changed, bills and prices that look wrong, and who hears about what.
        </p>
      </div>

      {noPilot ? (
        <Card>
          <EmptyState
            title="No pilot results yet"
            body="Results appear here once a pilot has run for a few teams, with numbers from before and after."
            action={
              <Button asChild>
                <Link to={paths.companyPage(company.slug, 'savings-ideas')}>See savings ideas</Link>
              </Button>
            }
          />
        </Card>
      ) : pilot.isError ? (
        <InlineError
          message="We couldn't load the pilot results."
          onRetry={() => void pilot.refetch()}
        />
      ) : pilot.data ? (
        <PilotResults report={pilot.data} slug={company.slug} />
      ) : (
        <PilotResultsSkeleton />
      )}

      {anomalies.isError ? (
        <InlineError
          message="We couldn't load unusual spending and price changes."
          onRetry={() => void anomalies.refetch()}
        />
      ) : anomalies.data ? (
        <AnomaliesSection
          items={anomalies.data.items}
          slug={company.slug}
          desktop={desktop}
          canCheck={canCheckAnomalies(company.role)}
        />
      ) : (
        <AnomaliesSkeleton />
      )}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div ref={alertsRef} id="alerts" tabIndex={-1} className="scroll-mt-20 outline-none">
          {alerts.isError ? (
            <InlineError
              message="We couldn't load your alerts."
              onRetry={() => void alerts.refetch()}
            />
          ) : alerts.data ? (
            <AlertsCard items={alerts.data.items} canManage={canManageAlerts(company.role)} />
          ) : (
            <AlertsSkeleton />
          )}
        </div>

        {scheduled.isError ? (
          <InlineError
            message="We couldn't load your reports."
            onRetry={() => void scheduled.refetch()}
          />
        ) : scheduled.data ? (
          <ScheduledReportsCard
            items={scheduled.data.items}
            canManage={canManageReports(company.role)}
            userEmail={user?.email}
          />
        ) : (
          <ScheduledReportsSkeleton />
        )}
      </div>
    </div>
  );
}
