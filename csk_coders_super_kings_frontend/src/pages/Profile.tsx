import { useEffect, useRef } from 'react';
import { Info } from 'lucide-react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { PROVIDER_NAME, SIGN_IN_PROVIDERS, type SignInProvider } from '@/api/profile';
import { InlineError } from '@/components/common/InlineError';
import { UserAvatar } from '@/components/common/UserAvatar';
import { AppFrame, NoCompanyFrame } from '@/components/layout/AppFrame';
import { CompaniesSection } from '@/components/profile/CompaniesSection';
import { DetailsSection } from '@/components/profile/DetailsSection';
import { PasswordSection } from '@/components/profile/PasswordSection';
import { PhotoSection } from '@/components/profile/PhotoSection';
import { ProfileSkeleton } from '@/components/profile/ProfileSkeleton';
import { SessionsSection } from '@/components/profile/SessionsSection';
import { SignInMethodsSection } from '@/components/profile/SignInMethodsSection';
import { TwoStepSection } from '@/components/profile/TwoStepSection';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { profileErrorText, useProfile } from '@/hooks/useProfile';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';
import { getLastCompanySlug, session } from '@/lib/session';

/** What ?error= from the Google/Microsoft round trip means, in plain words. */
const LINK_ERROR: Record<string, string> = {
  oauth_denied: 'Connecting was cancelled.',
  identity_in_use: 'That account is already connected to another SpendWise user.',
  already_linked: 'That account type is already connected. Disconnect it first.',
  email_not_verified: "That account's email isn't verified.",
  invalid_state: 'The link expired. Try connecting again.',
  session_ended: 'Your session ended. Sign in and try again.',
  provider_not_configured: "This sign-in method isn't available yet.",
};

/** /settings/profile -> /profile, keeping ?linked= or ?error= for the toast. */
export function ProfileOAuthReturn() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: paths.profile, search }} replace />;
}

const isProvider = (v: string | null): v is SignInProvider =>
  v !== null && (SIGN_IN_PROVIDERS as readonly string[]).includes(v);

/**
 * Your profile (/profile). The same in every company. Sits in the company shell when the person
 * has a company (like Help & support), otherwise in the plain top bar.
 */
export default function Profile() {
  useDocumentTitle('Your profile');
  const { memberships } = useSession();
  const { data: profile, isPending, isError, error, refetch, isFetching } = useProfile();
  const [params, setParams] = useSearchParams();
  const handledReturn = useRef(false);

  const lastSlug = getLastCompanySlug();
  const activeMembership = memberships.find((m) => m.slug === lastSlug) ?? memberships[0];

  useEffect(() => {
    session.setCompany(activeMembership?.companyId ?? null);
  }, [activeMembership?.companyId]);

  // Keep the top bar's name and picture the same as the profile
  useEffect(() => {
    if (profile)
      session.updateUser({ name: profile.name, email: profile.email, avatar: profile.avatar });
  }, [profile]);

  // Back from Google/Microsoft: say how it went once, then tidy the URL
  useEffect(() => {
    const linked = params.get('linked');
    const linkError = params.get('error');
    if (handledReturn.current || (!linked && !linkError)) return;
    handledReturn.current = true;
    if (isProvider(linked)) {
      toast.success(`${PROVIDER_NAME[linked]} connected. You can now sign in with it.`);
      void refetch();
    } else if (linkError) {
      toast.error(LINK_ERROR[linkError] ?? "We couldn't connect that account. Try again.");
    }
    const next = new URLSearchParams(params);
    next.delete('linked');
    next.delete('error');
    setParams(next, { replace: true });
  }, [params, setParams, refetch]);

  const count = profile?.companies.length ?? 0;

  const content = (
    <main className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-8 sm:py-8">
      {isPending ? (
        <ProfileSkeleton />
      ) : isError ? (
        <div className="grid gap-4">
          <h1 className="sw-title font-heading text-[26px] font-semibold leading-tight text-foreground">
            Your profile
          </h1>
          <InlineError
            message={profileErrorText(error, "We couldn't load your profile.")}
            onRetry={() => void refetch()}
          />
        </div>
      ) : (
        <div className="grid gap-6" aria-busy={isFetching}>
          <header className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <UserAvatar name={profile.name} avatar={profile.avatar} size="lg" />
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Your profile
              </p>
              <h1 className="sw-title truncate font-heading text-[26px] font-semibold leading-tight text-foreground">
                {profile.name}
              </h1>
              <p className="truncate text-sm text-muted-foreground">{profile.email}</p>
              <p className="text-sm text-muted-foreground">
                Member of {count} {count === 1 ? 'company' : 'companies'}
              </p>
            </div>
          </header>
          <p className="flex items-start gap-2 rounded-control border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            These settings apply in every company you belong to.
          </p>

          <PhotoSection profile={profile} />
          <DetailsSection profile={profile} />
          <PasswordSection profile={profile} />
          <TwoStepSection profile={profile} />
          <SignInMethodsSection profile={profile} />
          <SessionsSection />
          <CompaniesSection profile={profile} />
        </div>
      )}
    </main>
  );

  return activeMembership ? (
    <AppFrame company={activeMembership}>{content}</AppFrame>
  ) : (
    <NoCompanyFrame>{content}</NoCompanyFrame>
  );
}
