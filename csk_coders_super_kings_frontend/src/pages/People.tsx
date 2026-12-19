import { MotionConfig } from 'framer-motion';
import { Link, useOutletContext } from 'react-router-dom';
import { ApiError } from '@/api/api';
import type { Membership } from '@/api/auth';
import type { PersonApp } from '@/api/people';
import { EmptyState } from '@/components/common/EmptyState';
import { InlineError } from '@/components/common/InlineError';
import { PeopleList, PeopleListSkeleton } from '@/components/people/PeopleList';
import { PeopleToolbar } from '@/components/people/PeopleToolbar';
import { PersonPanel, PersonPanelSkeleton } from '@/components/people/PersonPanel';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { usePeople, usePerson, useSendFromPerson } from '@/hooks/usePeople';
import { usePeopleParams } from '@/hooks/usePeopleParams';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';
import { canActOnIdea } from '@/lib/roles';

const n = (v: number) => v.toLocaleString('en-IN');

/** /m/:merchantSlug/people: anyone in the company, every app they have, when they last used it and what it costs. */
export default function People() {
  const company = useOutletContext<Membership>();
  const { user } = useSession();
  useDocumentTitle(`People · ${company.name}`);
  const isDesktop = useIsDesktop();
  const { query, personId, update, clearFilters, filtered } = usePeopleParams();

  const list = usePeople(query);
  const pages = list.data?.pages ?? [];
  const first = pages[0];
  const items = pages.flatMap((p) => p.items);

  // On a wide screen the first person is open; on a phone you pick one from the list
  const selectedId = personId ?? (isDesktop ? (items[0]?.id ?? null) : null);
  const person = usePerson(selectedId);
  const send = useSendFromPerson(company.slug);

  const canAct = (a: PersonApp) => canActOnIdea(company.role, a.ownerUserId, user?.id ?? null);
  const select = (id: string) => update({ person: id });
  const back = () => update({ person: undefined });
  const notFound = person.error instanceof ApiError && person.error.status === 404;

  const nobody = first !== undefined && !filtered && first.header.people === 0;
  const showList = isDesktop || !selectedId;

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative isolate grid gap-5">
        {/* Soft ambient wash scoped to People */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-6 left-0 right-0 -z-10 h-64 rounded-3xl bg-gradient-to-br from-indigo-100/45 via-orange-50/35 to-emerald-50/35 blur-2xl"
        />

        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="font-heading text-[28px] font-semibold leading-tight">People</h1>
            <p className="mt-1 text-muted-foreground">
              Pick anyone to see every app they have, when they last used it and what it costs.
            </p>
          </div>
          {first ? (
            <p className="inline-flex items-center gap-2 rounded-full border border-emerald-200/80 bg-emerald-50/90 px-3.5 py-1.5 text-xs font-semibold text-emerald-950 shadow-2xs">
              <span aria-hidden="true" className="size-2 rounded-full bg-emerald-500" />
              <span>
                {n(first.header.people)} people · {n(first.header.activeThisMonth)} used at least
                one app this month
              </span>
            </p>
          ) : list.isPending ? (
            <Skeleton className="h-7 w-72 rounded-full" />
          ) : null}
        </header>

        {nobody ? (
          <Card className="rounded-[22px]">
            <EmptyState
              className="py-12"
              title="No people yet"
              body="Connect your HR system and we'll list everyone, with the apps they have and what they cost."
              action={
                <Button asChild>
                  <Link to={paths.companyPage(company.slug, 'integrations')}>
                    Connect your HR system
                  </Link>
                </Button>
              }
            />
          </Card>
        ) : (
          <div className="grid items-start gap-5 md:grid-cols-[minmax(300px,5fr)_7fr]">
            {showList && (
              <Card className="overflow-hidden rounded-[22px] border-border/80 bg-card/90 shadow-sm backdrop-blur-sm">
                <div className="border-b border-border/70 bg-muted/20 p-4">
                  <PeopleToolbar query={query} update={update} />
                </div>
                {list.isError && !first ? (
                  <InlineError
                    className="m-4"
                    message="We couldn't load people."
                    onRetry={() => void list.refetch()}
                  />
                ) : !first ? (
                  <PeopleListSkeleton />
                ) : items.length === 0 ? (
                  <EmptyState
                    title="No one matches"
                    body="Try another search or chip."
                    action={
                      <Button type="button" variant="outline" onClick={clearFilters}>
                        Show everyone
                      </Button>
                    }
                  />
                ) : (
                  <PeopleList
                    items={items}
                    selectedId={selectedId}
                    onSelect={select}
                    of={filtered ? first.total : first.header.people}
                    sampleData={first.sampleData}
                    hasMore={list.hasNextPage}
                    loadingMore={list.isFetchingNextPage}
                    onMore={() => void list.fetchNextPage()}
                  />
                )}
              </Card>
            )}

            {selectedId && (
              <Card className="overflow-hidden rounded-[22px] border-border/80 bg-card/95 shadow-sm backdrop-blur-sm md:sticky md:top-6">
                {notFound ? (
                  <EmptyState
                    className="py-12"
                    title={`This person isn't in ${company.name}`}
                    body="They may have been removed, or the link is from another company."
                    action={
                      <Button type="button" variant="outline" onClick={back}>
                        Back to everyone
                      </Button>
                    }
                  />
                ) : person.isError ? (
                  <div className="p-4">
                    <InlineError
                      message="We couldn't load this person."
                      onRetry={() => void person.refetch()}
                    />
                  </div>
                ) : !person.data ? (
                  <PersonPanelSkeleton />
                ) : (
                  <PersonPanel
                    key={person.data.person.id}
                    detail={person.data}
                    canAct={canAct}
                    sending={send.isPending}
                    onSend={(subscriptionIds) =>
                      send.mutate({
                        personId: person.data!.person.id,
                        subscriptionIds,
                        name: person.data!.person.name,
                      })
                    }
                    onBack={isDesktop ? null : back}
                  />
                )}
              </Card>
            )}
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
