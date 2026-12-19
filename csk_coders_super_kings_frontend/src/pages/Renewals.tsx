import { CalendarPlus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import type { RenewalItem } from '@/api/renewals';
import { EmptyState } from '@/components/common/EmptyState';
import { InlineError } from '@/components/common/InlineError';
import { DecideDialog, ViewDialog } from '@/components/renewals/RenewalDialogs';
import { RenewalFilters } from '@/components/renewals/RenewalFilters';
import { RenewalKpis, RenewalKpisSkeleton } from '@/components/renewals/RenewalKpis';
import { RenewalList, RenewalListSkeleton, rowDomId } from '@/components/renewals/RenewalList';
import { RenewalTimeline } from '@/components/renewals/RenewalTimeline';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { useRenewalParams } from '@/hooks/useRenewalParams';
import { useDecideRenewal, useDownloadIcs, useRenewals } from '@/hooks/useRenewals';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';
import { canActOnIdea } from '@/lib/roles';

const WINDOW_WORDS = { '30': '30 days', '60': '60 days', '90': '90 days', all: 'year' } as const;

/** Move to a row and put focus on it (timeline dots, ?app= and ?vendor= links). */
function goToRow(id: string) {
  const el = document.getElementById(rowDomId(id));
  if (!el) return;
  el.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  el.focus({ preventScroll: true });
}

/** /m/:merchantSlug/renewals: what renews when, the last day to change or cancel it, and what to do. */
export default function Renewals() {
  const company = useOutletContext<Membership>();
  const { user } = useSession();
  useDocumentTitle(`Renewals · ${company.name}`);
  const isDesktop = useIsDesktop();
  const { query, focus, update } = useRenewalParams();

  const list = useRenewals(query);
  const pages = list.data?.pages ?? [];
  const first = pages[0];
  const items = useMemo(() => pages.flatMap((p) => p.items), [pages]);

  const decide = useDecideRenewal(company.slug);
  const ics = useDownloadIcs();
  const [deciding, setDeciding] = useState<RenewalItem | null>(null);
  const [viewing, setViewing] = useState<RenewalItem | null>(null);

  const canDecide = (item: RenewalItem) =>
    item.kind === 'CONTRACT'
      ? canActOnIdea(company.role, null, user?.id ?? null)
      : canActOnIdea(company.role, item.owner?.id ?? null, user?.id ?? null);

  // ?app=<id> or ?vendor=<name>: pick out that row once the list is here
  const highlight =
    (focus.app && items.find((i) => i.id === focus.app || i.appId === focus.app)) ||
    (focus.vendor &&
      items.find(
        (i) =>
          i.vendor?.toLowerCase() === focus.vendor || i.app.toLowerCase().includes(focus.vendor!),
      )) ||
    null;
  const highlightId = highlight ? highlight.id : null;
  const jumped = useRef<string | null>(null);
  useEffect(() => {
    if (highlightId && jumped.current !== highlightId) {
      jumped.current = highlightId;
      goToRow(highlightId);
    }
  }, [highlightId]);

  const noRenewals = first !== undefined && first.summary.upcoming === 0;

  return (
    <div className="grid gap-5">
      <header className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="max-w-3xl">
          <h1 className="font-heading text-[28px] font-semibold leading-tight">Renewals</h1>
          <p className="mt-1 text-muted-foreground">
            Most contracts renew on their own. Decide before the{' '}
            <strong className="font-semibold text-foreground">notice date</strong>, the last day you
            can still change or cancel.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="w-full md:w-auto"
          disabled={ics.isPending}
          onClick={() => ics.mutate({ kind: 'all', window: query.window })}
        >
          <CalendarPlus aria-hidden="true" />
          Add to my calendar
        </Button>
      </header>

      {first ? (
        <RenewalKpis summary={first.summary} />
      ) : list.isError ? null : (
        <RenewalKpisSkeleton />
      )}

      <RenewalFilters query={query} counts={first?.summary.counts} update={update} />

      {first && isDesktop && <RenewalTimeline timeline={first.timeline} onPick={goToRow} />}

      {list.isError && !first ? (
        <InlineError message="We couldn't load renewals." onRetry={() => void list.refetch()} />
      ) : !first ? (
        <RenewalListSkeleton />
      ) : noRenewals ? (
        <Card>
          <EmptyState
            className="py-12"
            title="No renewals yet"
            body="Add your subscriptions and we'll show when each one renews and the last day to change it."
            action={
              <Button asChild>
                <Link to={paths.companyPage(company.slug, 'subscriptions')}>
                  Add your subscriptions
                </Link>
              </Button>
            }
          />
        </Card>
      ) : items.length === 0 ? (
        <Card>
          {query.status ? (
            <EmptyState
              title={
                query.status === 'needs_decision'
                  ? 'Nothing needs a decision right now'
                  : 'Nothing is being approved right now'
              }
              body={`In the next ${WINDOW_WORDS[query.window]}.`}
              action={
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => update({ status: undefined })}
                >
                  Show everything
                </Button>
              }
            />
          ) : (
            <EmptyState
              title={`Nothing renews in the next ${WINDOW_WORDS[query.window]}`}
              body="Look further ahead to see what's coming."
              action={
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => update({ window: query.window === '90' ? 'all' : '90' })}
                >
                  {query.window === '90' ? 'Show all' : 'Show 90 days'}
                </Button>
              }
            />
          )}
        </Card>
      ) : (
        <>
          {list.isError && (
            <InlineError
              message="We couldn't refresh renewals."
              onRetry={() => void list.refetch()}
            />
          )}
          <RenewalList
            items={items}
            groups={first.groups}
            highlightId={highlightId}
            actions={{
              slug: company.slug,
              canDecide,
              onDecide: (item) => {
                decide.reset();
                setDeciding(item);
              },
              onView: setViewing,
              onCalendar: (item) => ics.mutate({ kind: 'one', item }),
            }}
          />
          {list.hasNextPage && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                disabled={list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                {list.isFetchingNextPage ? 'Loading…' : 'Show more'}
              </Button>
            </div>
          )}
        </>
      )}

      <DecideDialog
        item={deciding}
        open={deciding !== null}
        onOpenChange={(open) => !open && setDeciding(null)}
        pending={decide.isPending}
        error={decide.error}
        onSubmit={(input) =>
          deciding &&
          decide.mutate({ item: deciding, input }, { onSuccess: () => setDeciding(null) })
        }
      />
      <ViewDialog
        item={viewing}
        slug={company.slug}
        open={viewing !== null}
        onOpenChange={(open) => !open && setViewing(null)}
      />
    </div>
  );
}
