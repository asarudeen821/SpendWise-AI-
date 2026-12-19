import { AuthScene } from '@/components/auth/AuthScene';
import { SIGN_UP_BRAND } from '@/components/auth/brandContent';
import { SignUpForm } from '@/components/auth/SignUpForm';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { paths } from '@/lib/paths';

/**
 * /signup: the same design as Sign in (cinematic hero, night background, glass card), with the
 * 2-step sign-up card. One column on mobile.
 */
export default function SignUp() {
  useDocumentTitle('Create your account');

  return (
    <AuthScene
      hero={{
        content: SIGN_UP_BRAND,
        navLink: { to: paths.login, label: 'Already have an account? Sign in' },
        badge: 'Free during your pilot · set up in minutes',
        serifFrom: 'in about 10 minutes.',
      }}
      unlockMessage="Account ready"
    >
      <SignUpForm />
    </AuthScene>
  );
}
