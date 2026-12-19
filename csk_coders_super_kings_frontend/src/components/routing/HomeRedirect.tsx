import { Navigate } from 'react-router-dom';
import { useSession } from '@/hooks/useSession';
import { homePath } from '@/lib/postLoginPath';
import { getLastCompanySlug } from '@/lib/session';

/** "/" for a signed-in user: their last company, or the right fallback. */
export function HomeRedirect() {
  const { memberships } = useSession();
  return <Navigate to={homePath(memberships, getLastCompanySlug())} replace />;
}
