import { useLocation, useSearchParams } from 'react-router-dom';
import { AuthScene } from '@/components/auth/AuthScene';
import { SIGN_IN_BRAND } from '@/components/auth/brandContent';
import { FormError } from '@/components/auth/FormError';
import { SignInForm } from '@/components/auth/SignInForm';
import { BlurInHeading, FadeUp } from '@/components/auth/SignInMotion';
import { SsoButtons } from '@/components/auth/SsoButtons';
import { Separator } from '@/components/ui/separator';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { paths, type LoginLocationState } from '@/lib/paths';

const OAUTH_ERRORS: Record<string, string> = {
  provider_not_configured:
    'Google/Microsoft sign-in is not configured on this server yet. Please sign in with your email and password below.',
  no_account:
    'No SpendWise AI account is linked to that Google or Microsoft account yet. Sign up first, or sign in with your email and password.',
  oauth_denied: 'Sign-in was cancelled. Please try again or use your email and password.',
  invalid_state: 'Your sign-in session expired. Please try again.',
  oauth_failed: "We couldn't complete sign-in with that provider. Please try again or use your email and password.",
};

/** /login: cinematic hero on the left, the sign-in card on the right; one column on mobile. */
export default function SignIn() {
  useDocumentTitle('Sign in');
  // Set by the 2-step check when its challenge expired
  const notice = (useLocation().state as LoginLocationState | null)?.notice;
  const [searchParams] = useSearchParams();
  const oauthError = searchParams.get('error');
  const oauthMessage = oauthError ? (OAUTH_ERRORS[oauthError] ?? OAUTH_ERRORS.oauth_failed) : null;

  return (
    <AuthScene
      hero={{
        content: SIGN_IN_BRAND,
        navLink: { to: paths.signup, label: 'New here? Add your company' },
        badge: 'Pilot results and smart alerts are here',
      }}
      unlockMessage="Unlocked"
    >
      <div className="flex flex-col items-center text-center">
        <BlurInHeading
          text="Welcome back"
          className="font-heading text-2xl font-semibold leading-tight tracking-tight"
        />
        <FadeUp delay={0.5}>
          <p className="mt-1.5 text-sm text-muted-foreground">Sign in with your company or personal email.</p>
        </FadeUp>
      </div>

      {notice === 'expired' && (
        <FormError tone="warning" className="mt-4">
          Your sign-in took too long. Please start again.
        </FormError>
      )}

      {oauthMessage && (
        <FormError tone="warning" className="mt-4">
          {oauthMessage}
        </FormError>
      )}

      <div className="si-sso-wrap mt-6">
        <SsoButtons iconOnly />
      </div>

      <div className="si-sep-wrap my-5 flex items-center gap-3 text-xs text-muted-foreground">
        <Separator className="flex-1" />
        <span>or with email</span>
        <Separator className="flex-1" />
      </div>

      <SignInForm />
    </AuthScene>
  );
}
