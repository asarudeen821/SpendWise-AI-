import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { FullPageLoader } from '@/components/common/FullPageLoader';
import { IdleTimeoutDialog } from '@/components/common/IdleTimeoutDialog';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';

/** Wraps signed-in routes. Guests go to /login and come back here afterwards. */
export function RequireAuth() {
  const { status } = useSession();
  const location = useLocation();

  if (status === 'checking') return <FullPageLoader />;

  if (status === 'signedOut') {
    const here = `${location.pathname}${location.search}`;
    const to = here === '/' ? paths.login : `${paths.login}?${new URLSearchParams({ next: here })}`;
    return <Navigate to={to} replace />;
  }

  return (
    <>
      <Outlet />
      <IdleTimeoutDialog />
    </>
  );
}
