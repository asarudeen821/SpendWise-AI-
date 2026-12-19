import { useEffect, useMemo } from 'react';
import { Navigate, Outlet, useLocation, useMatches, useParams } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import { usePageEnter } from '@/components/design/usePageEnter';
import { ReadOnlyBanner } from '@/components/platform/ReadOnlyBanner';
import { Skeleton } from '@/components/ui/skeleton';
import { ReadOnlyProvider, useStaffView } from '@/context/ReadOnlyContext';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';
import { session, setLastCompanySlug } from '@/lib/session';
import { staffView } from '@/lib/staffView';
import { AppFrame } from './AppFrame';

/** Route handle: the page draws its own full-width header and lays itself out (e.g. Ask SpendWise). */
export interface LayoutHandle {
  fullBleed?: boolean;
}

const isLayoutHandle = (h: unknown): h is LayoutHandle =>
  typeof h === 'object' && h !== null && 'fullBleed' in h;

/**
 * Shell for /m/:merchantSlug/*: left sidebar plus top bar around the page.
 * Sets the current company (sent as X-Merchant-Id) and remembers it as the last company.
 *
 * SpendWise staff viewing a company read-only aren't members: the open staff view stands in for the
 * membership (role VIEWER), a yellow banner sits on top, and every action is hidden.
 */
export function AppLayout() {
  const { merchantSlug } = useParams();
  const { memberships, companyId } = useSession();
  const view = useStaffView();
  const viewHere = view && view.slug === merchantSlug ? view : null;
  const staffMembership = useMemo<Membership | null>(
    () =>
      viewHere
        ? {
            companyId: viewHere.companyId,
            slug: viewHere.slug,
            name: viewHere.name,
            role: 'VIEWER',
          }
        : null,
    [viewHere],
  );
  const membership = staffMembership ?? memberships.find((m) => m.slug === merchantSlug);
  const fullBleed = useMatches().some((m) => isLayoutHandle(m.handle) && m.handle.fullBleed);
  // Smooth entrance when moving between pages (looks only: nothing is remounted)
  const enterRef = usePageEnter<HTMLDivElement>(useLocation().pathname);

  useEffect(() => {
    // A read-only view is for one company only
    if (view && !viewHere) staffView.end();
  }, [view, viewHere]);

  useEffect(() => {
    if (!membership) return;
    session.setCompany(membership.companyId);
    if (!staffMembership) setLastCompanySlug(membership.slug);
  }, [membership, staffMembership]);

  // Not a member of this company: send them to their list instead
  if (!membership) return <Navigate to={paths.companies} replace />;

  // The page must not fetch until X-Merchant-Id is this company's, or it would show the last one's data
  const ready = companyId === membership.companyId;
  const page = ready ? <Outlet context={membership} /> : <Skeleton className="h-40" />;

  return (
    <ReadOnlyProvider view={viewHere}>
      {viewHere && <ReadOnlyBanner view={viewHere} />}
      <AppFrame company={membership}>
        {fullBleed ? (
          // Full height below the 4rem top bar, so the page can pin its composer to the bottom
          <div ref={enterRef} className="flex min-h-[calc(100vh-4rem)] min-w-0 flex-col">
            {page}
          </div>
        ) : (
          <main className="sw-fade sw-page mx-auto w-full max-w-[1100px] px-4 py-6 sm:px-5">
            <div ref={enterRef}>{page}</div>
          </main>
        )}
      </AppFrame>
    </ReadOnlyProvider>
  );
}
