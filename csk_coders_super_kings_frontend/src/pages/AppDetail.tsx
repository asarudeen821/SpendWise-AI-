import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import { ApiError } from '@/api/api';
import { ActivityCard } from '@/components/appDetail/ActivityCard';
import { ContractCard } from '@/components/appDetail/ContractCard';
import { DetailHeader } from '@/components/appDetail/DetailHeader';
import { DetailSkeleton } from '@/components/appDetail/DetailSkeleton';
import { SeatsSection } from '@/components/appDetail/SeatsSection';
import { SuggestionBanner } from '@/components/appDetail/SuggestionBanner';
import { InShort, Kpis } from '@/components/appDetail/Summary';
import { UsageChart } from '@/components/appDetail/UsageChart';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useSession } from '@/hooks/useSession';
import { useAppDetail } from '@/hooks/useSubscriptionDetail';
import { paths } from '@/lib/paths';
import { canAddApp, canEditApp } from '@/lib/roles';

/** /m/:merchantSlug/subscriptions/:id (and the older /applications/:appId) */
export default function AppDetail() {
  const params = useParams();
  const appId = params.id ?? params.appId ?? '';
  const company = useOutletContext<Membership>();
  const { user } = useSession();
  const { app, usage, contract, activity } = useAppDetail(appId);
  useDocumentTitle(`${app.data?.name ?? 'App'} · ${company.name}`);

  if (app.error instanceof ApiError && app.error.status === 404) {
    return (
      <Card className="p-6">
        <h1 className="font-heading text-2xl font-semibold">We couldn't find that app</h1>
        <p className="mt-1 text-muted-foreground">It may have been removed from {company.name}.</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to={paths.companyPage(company.slug, 'subscriptions')}>Back to subscriptions</Link>
        </Button>
      </Card>
    );
  }
  if (app.isError) {
    return <InlineError message="We couldn't load this app." onRetry={() => void app.refetch()} />;
  }
  if (!app.data) return <DetailSkeleton />;

  const a = app.data;
  const canEdit = canEditApp(company.role, a.owner?.id ?? null, user?.id ?? null);

  return (
    <div className="grid gap-4">
      <DetailHeader
        app={a}
        slug={company.slug}
        canEdit={canEdit}
        canEditAll={canAddApp(company.role)}
      />
      <InShort app={a} />
      <Kpis app={a} />
      <SuggestionBanner app={a} canSend={canEdit} />
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        {usage.isError ? (
          <InlineError
            message="We couldn't load the usage chart."
            onRetry={() => void usage.refetch()}
          />
        ) : usage.data ? (
          <UsageChart usage={usage.data} appName={a.name} />
        ) : (
          <Skeleton className="h-72" />
        )}
        {contract.isError ? (
          <InlineError
            message="We couldn't load the contract."
            onRetry={() => void contract.refetch()}
          />
        ) : contract.isPending ? (
          <Skeleton className="h-72" />
        ) : (
          <ContractCard contract={contract.data ?? null} vendor={a.vendor} />
        )}
      </div>
      <SeatsSection
        appId={a.id}
        company={company.name.split(' ')[0] ?? company.name}
        canReassign={canEdit}
      />
      {activity.isError ? (
        <InlineError
          message="We couldn't load the history."
          onRetry={() => void activity.refetch()}
        />
      ) : activity.data ? (
        <ActivityCard items={activity.data} />
      ) : (
        <Skeleton className="h-40" />
      )}
    </div>
  );
}
