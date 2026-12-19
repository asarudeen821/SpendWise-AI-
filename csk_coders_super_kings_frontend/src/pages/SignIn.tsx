import { useLocation } from 'react-router-dom';
import { AuthScene } from '@/components/auth/AuthScene';
import { SIGN_IN_BRAND } from '@/components/auth/brandContent';
import { FormError } from '@/components/auth/FormError';
import { SignInForm } from '@/components/auth/SignInForm';
import { BlurInHeading, FadeUp } from '@/components/auth/SignInMotion';
import { SsoButtons } from '@/components/auth/SsoButtons';
import { Separator } from '@/components/ui/separator';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { paths, type LoginLocationState } from '@/lib/paths';

/** /login: cinematic hero on the left, the sign-in card on the right; one column on mobile. */
export default function SignIn() {
  useDocumentTitle('Sign in');
  // Set by the 2-step check when its challenge expired
  const notice = (useLocation().state as LoginLocationState | null)?.notice;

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
