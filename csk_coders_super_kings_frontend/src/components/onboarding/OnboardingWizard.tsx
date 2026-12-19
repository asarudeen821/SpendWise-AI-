import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import type { Membership } from '@/api/auth';
import { onboardingKeys } from '@/api/onboarding';
import { dashboardKeys } from '@/hooks/useDashboard';
import { integrationKeys } from '@/hooks/useIntegrations';
import { useOnboarding } from '@/hooks/useOnboarding';
import { useSession } from '@/hooks/useSession';
import { oauthErrorText } from '@/lib/oauthErrors';
import { isOnboardingStep, type OnboardingStep } from '@/lib/onboardingOptions';
import { paths } from '@/lib/paths';
import { session, setLastCompanySlug } from '@/lib/session';
import { CompanyStep } from './CompanyStep';
import { DataStep, type ImportDraft } from './DataStep';
import { OnboardingLayout } from './OnboardingLayout';
import { ResultsStep } from './ResultsStep';
import { LoadError, SkeletonBlock } from './shared';
import { TeamStep, type TeamDraft } from './TeamStep';

/** The 4-step setup for one company. Steps live in ?step= so browser Back works. */
export function OnboardingWizard({ company }: { company: Membership }) {
  const { companyId: activeCompanyId, user } = useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  // Requests for this company carry its X-Merchant-Id
  useEffect(() => {
    session.setCompany(company.companyId);
    setLastCompanySlug(company.slug);
  }, [company.companyId, company.slug]);
  const ready = activeCompanyId === company.companyId;

  const { progress, finishStep, complete, skip } = useOnboarding(company.companyId, ready);

  // Back from Google's or Microsoft's sign-in page: ?connected=<key> or ?error=<code>. Say so once, then tidy the URL.
  const returned = useRef(false);
  const connectedKey = params.get('connected');
  const oauthError = params.get('error');
  useEffect(() => {
    if (!ready || returned.current || (connectedKey === null && oauthError === null)) return;
    returned.current = true;
    if (connectedKey !== null) {
      toast.success('Your system is connected');
      void queryClient.invalidateQueries({ queryKey: onboardingKeys.progress(company.companyId) });
      void queryClient.invalidateQueries({ queryKey: integrationKeys.list(company.companyId) });
    } else if (oauthError !== null) {
      toast.error(oauthErrorText(oauthError));
    }
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('connected');
        next.delete('error');
        return next;
      },
      { replace: true },
    );
  }, [ready, connectedKey, oauthError, queryClient, company.companyId, setParams]);

  // What the user typed on steps 2 and 3, kept while they move around
  const [importDraft, setImportDraft] = useState<ImportDraft | null>(null);
  const [teamDraft, setTeamDraft] = useState<TeamDraft | null>(null);

  if (!ready || progress.isPending) return <WizardSkeleton companyName={company.name} />;
  if (progress.isError) {
    return (
      <div className="mx-auto max-w-[560px] px-4 py-16">
        <LoadError
          message="We couldn't load your setup progress."
          onRetry={() => void progress.refetch()}
        />
      </div>
    );
  }

  const { currentStep: reached, completed, finishedAt, dataSource } = progress.data;
  if (finishedAt) return <Navigate to={paths.overview(company.slug)} replace />;

  // Only steps already reached can be opened
  const asked = Number(params.get('step'));
  const step: OnboardingStep = isOnboardingStep(asked) && asked <= reached ? asked : reached;

  const goTo = (next: OnboardingStep) => setParams({ step: String(next) });
  const finish = (done: OnboardingStep) => goTo(finishStep(done));
  const back = () => goTo(Math.max(1, step - 1) as OnboardingStep);

  /** "Skip for now": setup ends here; Overview's checklist shows what is left. */
  function skipSetup() {
    skip.mutate(undefined, {
      onSuccess: (done) => {
        queryClient.setQueryData(onboardingKeys.progress(company.companyId), done);
        void queryClient.invalidateQueries({ queryKey: dashboardKeys.summary(company.companyId) });
        void queryClient.invalidateQueries({
          queryKey: dashboardKeys.nextSteps(company.companyId),
        });
        navigate(paths.overview(company.slug), { replace: true });
        toast.success('You can finish setup from Overview');
      },
      onError: () => toast.error("We couldn't skip setup. Try again."),
    });
  }

  function seeRecommendations() {
    complete.mutate(undefined, {
      onSuccess: () => {
        navigate(paths.recommendations(company.slug), { replace: true });
        queryClient.removeQueries({ queryKey: onboardingKeys.progress(company.companyId) });
      },
      onError: () => toast.error("We couldn't finish setup. Try again."),
    });
  }

  return (
    <OnboardingLayout
      companyName={company.name}
      step={step}
      reached={reached}
      completed={completed}
      onSelectStep={goTo}
      wide={step === 2}
    >
      {step === 1 && <CompanyStep companyId={company.companyId} onDone={() => finish(1)} />}
      {step === 2 && (
        <DataStep
          companyId={company.companyId}
          dataSource={dataSource}
          draft={importDraft}
          onDraftChange={setImportDraft}
          onBack={back}
          onSkip={skipSetup}
          onDone={() => finish(2)}
        />
      )}
      {step === 3 && (
        <TeamStep
          companySlug={company.slug}
          ownEmail={user?.email ?? null}
          draft={teamDraft}
          onDraftChange={setTeamDraft}
          onBack={back}
          onSkip={skipSetup}
          onDone={() => finish(3)}
        />
      )}
      {step === 4 && (
        <ResultsStep
          companyId={company.companyId}
          onBack={back}
          onBringData={() => goTo(2)}
          onFinish={seeRecommendations}
          finishing={complete.isPending}
        />
      )}
    </OnboardingLayout>
  );
}

function WizardSkeleton({ companyName }: { companyName: string }) {
  return (
    <OnboardingLayout
      companyName={companyName}
      step={1}
      reached={1}
      completed={[]}
      onSelectStep={() => undefined}
    >
      <div className="grid gap-4" aria-busy="true">
        <span className="sr-only">Loading your setup…</span>
        <SkeletonBlock className="h-3 w-20" />
        <SkeletonBlock className="h-8 w-2/3" />
        <SkeletonBlock className="h-3 w-full" />
        <SkeletonBlock className="mt-4 h-64 w-full rounded-card" />
      </div>
    </OnboardingLayout>
  );
}
