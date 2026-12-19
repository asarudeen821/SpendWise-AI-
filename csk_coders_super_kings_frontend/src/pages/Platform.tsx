import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getMe, meKeys } from '@/api/me';
import type { PlatformCompany, PlatformCompanyStatus } from '@/api/platform';
import { EmptyState } from '@/components/common/EmptyState';
import { FullPageLoader } from '@/components/common/FullPageLoader';
import { InlineError } from '@/components/common/InlineError';
import { PauseDialog, type StatusChange } from '@/components/platform/PauseDialog';
import {
  PlatformCompanyCards,
  PlatformCompanyTable,
  type RowActions,
} from '@/components/platform/PlatformCompanyList';
import { PlatformKpis } from '@/components/platform/PlatformKpis';
import { PlatformShell } from '@/components/platform/PlatformShell';
import { PlatformToolbar } from '@/components/platform/PlatformToolbar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { usePlatformCompanies, useViewReadOnly } from '@/hooks/usePlatform';
import { paths } from '@/lib/paths';
import { staffView } from '@/lib/staffView';
import NotFound from './NotFound';

const SEARCH_DEBOUNCE_MS = 300;

function ListSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading companies"
      className="grid gap-2 rounded-[14px] border border-[#ECE4E2] bg-white p-4"
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex items-center gap-3 py-2">
          <Skeleton className="size-9 rounded-lg" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}

/** The list screen: KPIs, toolbar, table (cards on phones), infinite scroll, dialogs. */
function Merchants() {
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();
  const [searchInput, setSearchInput] = useState('');
  const [status, setStatus] = useState<PlatformCompanyStatus | null>(null);
  const [change, setChange] = useState<StatusChange | null>(null);
  const search = useDebouncedValue(searchInput.trim(), SEARCH_DEBOUNCE_MS);

  const list = usePlatformCompanies(search, status);
  const view = useViewReadOnly();
  const first = list.data?.pages[0];
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  // Coming back here ends any read-only view that is still open
  useEffect(() => staffView.end(), []);

  // Infinite scroll: load the next page when the end of the list comes into view
  const sentinel = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !hasNextPage || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const actions: RowActions = {
    opening: view.isPending ? (view.variables?.id ?? null) : null,
    onView: (company: PlatformCompany) =>
      view.mutate(company, {
        onSuccess: (result) => navigate(paths.companyPage(result.slug, 'overview')),
      }),
    onPause: (company) => setChange({ company, action: 'pause' }),
    onResume: (company) => setChange({ company, action: 'resume' }),
  };

  const clear = () => {
    setSearchInput('');
    setStatus(null);
  };

  return (
    <div className="grid gap-5">
      <header>
        <h1 className="font-heading text-2xl font-semibold text-[#20212B] sm:text-[28px]">
          Merchants
        </h1>
        <p className="mt-1 text-[#6B5F60]">Every company on SpendWise</p>
      </header>

      <PlatformKpis kpis={first?.kpis} />
      <PlatformToolbar
        search={searchInput}
        onSearch={setSearchInput}
        status={status}
        onStatus={setStatus}
        counts={first?.counts}
      />

      {list.isPending ? (
        <ListSkeleton />
      ) : list.isError && items.length === 0 ? (
        <InlineError message="We couldn't load companies." onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <div className="rounded-[14px] border border-[#ECE4E2] bg-white">
          <EmptyState
            title="No companies match"
            body="Try another name or slug, or show every status."
            action={
              <Button type="button" variant="outline" className="h-10" onClick={clear}>
                Clear search
              </Button>
            }
          />
        </div>
      ) : (
        <>
          {isDesktop ? (
            <PlatformCompanyTable items={items} actions={actions} />
          ) : (
            <PlatformCompanyCards items={items} actions={actions} />
          )}
          <div ref={sentinel} />
          {list.isFetchNextPageError && (
            <InlineError
              message="We couldn't load more companies."
              onRetry={() => void fetchNextPage()}
            />
          )}
          {hasNextPage && !list.isFetchNextPageError && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                className="h-10"
                disabled={isFetchingNextPage}
                onClick={() => void fetchNextPage()}
              >
                {isFetchingNextPage ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          )}
        </>
      )}

      <PauseDialog change={change} onClose={() => setChange(null)} />
    </div>
  );
}

/** /platform: the SpendWise staff console. Everyone who isn't staff sees the NotFound page. */
export default function Platform() {
  useDocumentTitle('Staff console · SpendWise');
  const me = useQuery({ queryKey: meKeys.me, queryFn: getMe });

  if (me.isPending) return <FullPageLoader />;
  if (me.isError) {
    return (
      <div className="mx-auto max-w-lg p-6">
        <InlineError message="We couldn't check your access." onRetry={() => void me.refetch()} />
      </div>
    );
  }
  if (!me.data.isPlatformAdmin) return <NotFound />;

  return (
    <PlatformShell userName={me.data.name}>
      <Merchants />
    </PlatformShell>
  );
}
