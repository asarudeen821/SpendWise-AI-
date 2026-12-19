import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { getMe, getMemberships, meKeys } from '@/api/me';
import { Logo } from '@/components/common/Logo';
import { AddCompanyCard } from '@/components/companies/AddCompanyCard';
import { CompanyCard } from '@/components/companies/CompanyCard';
import { CompanyCardSkeleton } from '@/components/companies/CompanyCardSkeleton';
import {
  activeCount,
  filterMemberships,
  lastOpenedId,
  memberOfText,
  sortMemberships,
} from '@/components/companies/companyPicker';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { recordLastOpened, useOpenCompany } from '@/hooks/useOpenCompany';
import { useSession } from '@/hooks/useSession';
import { useSignOut } from '@/hooks/useSignOut';
import { paths } from '@/lib/paths';
import { session, setLastCompanySlug } from '@/lib/session';

const linkClass =
  'rounded-sm font-medium text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer';

/** /companies: after sign-in, for people in more than one company. */
export default function Companies() {
  useDocumentTitle('Choose a company');
  const { user } = useSession();
  const signOut = useSignOut();
  const { open, openingId } = useOpenCompany();
  const me = useQuery({ queryKey: meKeys.me, queryFn: getMe });
  const memberships = useQuery({ queryKey: meKeys.memberships, queryFn: getMemberships });
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  const list = useMemo(() => sortMemberships(memberships.data ?? []), [memberships.data]);
  const visible = useMemo(() => filterMemberships(list, query), [list, query]);
  const lastId = useMemo(() => lastOpenedId(list), [list]);
  const showSearch = list.length >= 2;

  // One active company: skip the picker. A single paused one stays, so the person sees why.
  const only = list.length === 1 && list[0]?.status === 'ACTIVE' ? list[0] : null;

  useEffect(() => {
    if (!only) return;
    session.setCompany(only.companyId);
    setLastCompanySlug(only.slug);
    recordLastOpened(only.companyId);
  }, [only]);

  // Start in the search box; on an error, start on the message
  useEffect(() => {
    if (memberships.isSuccess && showSearch) searchRef.current?.focus();
  }, [memberships.isSuccess, showSearch]);
  useEffect(() => {
    if (memberships.isError) errorRef.current?.focus();
  }, [memberships.isError]);

  if (only) return <Navigate to={paths.overview(only.slug)} replace />;

  const firstName = (me.data?.name ?? user?.name ?? '').trim().split(/\s+/)[0];
  const email = me.data?.email ?? user?.email;

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && query) {
      event.preventDefault();
      setQuery('');
    }
  };

  const clearSearch = () => {
    setQuery('');
    searchRef.current?.focus();
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[534px] flex-col items-center gap-3.5 px-4 pb-10 pt-12 sm:pt-16">
      <Logo />
      <h1 className="sw-title mt-2 text-center font-heading text-[26px] font-semibold leading-tight">
        {firstName ? `Welcome back, ${firstName}` : 'Welcome back'}
      </h1>
      {memberships.isSuccess && list.length > 0 && (
        <p className="text-center text-muted-foreground">{memberOfText(activeCount(list))}</p>
      )}

      <div className="mt-2 grid w-full gap-3.5">
        {memberships.isPending && (
          <section aria-busy="true" aria-label="Your companies">
            <p className="sr-only" role="status">
              Loading your companies
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <CompanyCardSkeleton />
              <CompanyCardSkeleton />
            </div>
          </section>
        )}

        {memberships.isError && (
          <div
            ref={errorRef}
            tabIndex={-1}
            role="alert"
            className="grid gap-3 rounded-card border border-danger/30 bg-danger-soft p-4 text-sm text-danger focus:outline-none sm:flex sm:items-center sm:justify-between"
          >
            <p className="font-medium">
              We couldn't load your companies. Check your connection and try again.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => void memberships.refetch()}
              disabled={memberships.isFetching}
            >
              {memberships.isFetching ? 'Trying again…' : 'Try again'}
            </Button>
          </div>
        )}

        {memberships.isSuccess && list.length === 0 && (
          <Card className="grid justify-items-center gap-3 p-6 text-center">
            <p className="font-semibold">You're not part of a company yet</p>
            <p className="text-muted-foreground">
              Add your company to start finding software savings.
            </p>
            <AddCompanyCard />
          </Card>
        )}

        {memberships.isSuccess && list.length > 0 && (
          <>
            {showSearch && (
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  ref={searchRef}
                  type="search"
                  aria-label="Search companies"
                  placeholder="Search companies"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={onSearchKeyDown}
                  className="h-10 pl-9"
                />
              </div>
            )}

            {visible.length > 0 ? (
              <ul aria-label="Your companies" className="grid gap-3 sm:grid-cols-2">
                {visible.map((m) => (
                  <li key={m.companyId} className="grid min-w-0">
                    <CompanyCard
                      membership={m}
                      isLast={m.companyId === lastId}
                      onOpen={(membership) => open(membership)}
                      busy={openingId === m.companyId}
                      disabled={openingId !== null}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="grid justify-items-center gap-3 rounded-card border border-border bg-card p-6 text-center">
                <p className="font-medium" role="status">
                  No companies match ‘{query.trim()}’
                </p>
                <Button variant="outline" size="sm" onClick={clearSearch}>
                  Clear search
                </Button>
              </div>
            )}

            <AddCompanyCard />
          </>
        )}

        <p className="text-center text-xs text-muted-foreground">
          {email && <>Signed in as {email} · </>}
          <button type="button" className={linkClass} onClick={() => void signOut()}>
            Use a different account
          </button>
        </p>
      </div>
    </main>
  );
}
