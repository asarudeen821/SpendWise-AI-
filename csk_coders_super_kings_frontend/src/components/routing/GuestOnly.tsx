import { useState } from 'react';
import { Navigate, Outlet, useSearchParams } from 'react-router-dom';
import { FullPageLoader } from '@/components/common/FullPageLoader';
import { useSession } from '@/hooks/useSession';
import { homePath, safeNext } from '@/lib/postLoginPath';
import { getLastCompanySlug } from '@/lib/session';

/**
 * Wraps /login, /signup and /forgot-password.
 * Someone who ARRIVES already signed in is sent to their last company.
 * Someone who signs in on this page is redirected by useSignIn instead,
 * so the 2FA, ?next= and company-count rules aren't overridden here.
 */
export function GuestOnly() {
  const { status, memberships } = useSession();
  const [searchParams] = useSearchParams();
  // Recorded once, the first time the session status is known
  const known = status !== 'checking';
  const [arrivedSignedIn, setArrivedSignedIn] = useState<boolean | null>(
    known ? status === 'signedIn' : null,
  );
  if (arrivedSignedIn === null && known) setArrivedSignedIn(status === 'signedIn');

  if (!known) return <FullPageLoader />;

  if ((arrivedSignedIn ?? status === 'signedIn') && status === 'signedIn') {
    const target =
      safeNext(searchParams.get('next')) ?? homePath(memberships, getLastCompanySlug());
    return <Navigate to={target} replace />;
  }

  return <Outlet />;
}
