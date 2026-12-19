import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileText, Plus, Upload } from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import type { Membership } from '@/api/auth';
import {
  exportSubscriptionsCsv,
  type Subscription,
  type SubscriptionCounts,
  type SubscriptionFilter,
  type SubscriptionQuery,
  type SubscriptionSort,
} from '@/api/subscriptions';
import { InlineError } from '@/components/common/InlineError';
import { AddAppSheet } from '@/components/subscriptions/AddAppSheet';
import { BulkBar } from '@/components/subscriptions/BulkBar';
import { ChangeOwnerDialog } from '@/components/subscriptions/ChangeOwnerDialog';
import { exportSubscriptions } from '@/components/subscriptions/exportCsv';
import { ImportDialog } from '@/components/subscriptions/ImportDialog';
import { SubscriptionCards } from '@/components/subscriptions/SubscriptionCards';
import { SubscriptionsSkeleton } from '@/components/subscriptions/SubscriptionsSkeleton';
import { SubscriptionsTable } from '@/components/subscriptions/SubscriptionsTable';
import { SubscriptionsToolbar } from '@/components/subscriptions/SubscriptionsToolbar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { useSession } from '@/hooks/useSession';
import { useSubscriptionOptions, useSubscriptions } from '@/hooks/useSubscriptions';
import { useSubscriptionParams } from '@/hooks/useSubscriptionParams';
import { paths } from '@/lib/paths';
import { canAddApp, canEditApp, canImportApps } from '@/lib/roles';

const NONE: ReadonlySet<string> = new Set();
const NO_ITEMS: Subscription[] = [];

/** How many apps the filters match, when the server's chip counts say so (not when a search or select narrows further). */
function knownTotal(q: SubscriptionQuery, counts: SubscriptionCounts | undefined): number | null {
  if (!counts || q.search || q.dept || q.owner) return null;
  const byChip: Record<SubscriptionFilter, number | undefined> = {
    all: counts.all,
    'needs-look': counts.needsLook,
    'renewing-soon': counts.renewingSoon,
    overlapping: counts.overlapping,
    cancelled: counts.cancelled,
  };
  return byChip[q.filter ?? 'all'] ?? null;
}

/** Click a column: ascending, then descending, then back to the board's order. */
const nextSort = (current: string | undefined, field: SubscriptionSort): string | undefined =>
  current === field ? `-${field}` : current === `-${field}` ? undefined : field;

/** /m/:merchantSlug/subscriptions */
export default function Subscriptions() {
  const company = useOutletContext<Membership>();
  const { user } = useSession();
  useDocumentTitle(`Subscriptions · ${company.name}`);

  const { query, update, clear, filtered } = useSubscriptionParams();
  const list = useSubscriptions(query);
  const options = useSubscriptionOptions();
  const isDesktop = useIsDesktop();

  // Ticks belong to the view you ticked them in: a new filter or page starts with none
  const view = JSON.stringify(query);
  const [ticks, setTicks] = useState<{ view: string; ids: ReadonlySet<string> }>({
    view,
    ids: new Set(),
  });
  const selected: ReadonlySet<string> = ticks.view === view ? ticks.ids : NONE;
  const setSelected = (next: ReadonlySet<string> | ((prev: ReadonlySet<string>) => Set<string>)) =>
    setTicks({ view, ids: typeof next === 'function' ? next(selected) : next });
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [ownerOpen, setOwnerOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const data = list.data;
  const items = useMemo(() => data?.pages.flatMap((p) => p.items) ?? NO_ITEMS, [data]);
  const counts = data?.pages[0]?.counts;
  const total = knownTotal(query, counts);
  const role = company.role;
  const userId = user?.id ?? null;
  const selectable = canAddApp(role) || role === 'APP_OWNER';
  const picked = useMemo(() => items.filter((s) => selected.has(s.id)), [items, selected]);
  const canChangeOwner =
    picked.length > 0 && picked.every((s) => canEditApp(role, s.owner?.id ?? null, userId));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const toggleAll = () =>
    setSelected(
      items.every((s) => selected.has(s.id)) ? new Set() : new Set(items.map((s) => s.id)),
    );

  /** Every app that matches the filters: the server builds the CSV. */
  const exportAll = async () => {
    setExporting(true);
    try {
      const n = await exportSubscriptionsCsv(query);
      toast.success(`Exported ${n} ${n === 1 ? 'app' : 'apps'}`);
    } catch {
      toast.error("We couldn't export your apps. Try again.");
    } finally {
      setExporting(false);
    }
  };

  // Load the next page when the end of the list scrolls into view
  const end = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  useEffect(() => {
    const node = end.current;
    if (!node || !hasNextPage || typeof IntersectionObserver === 'undefined') return;
    const watcher = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
    });
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, items.length]);

  const shortName = company.name.split(' ')[0];
  const noApps = counts !== undefined && counts.all === 0 && counts.cancelled === 0 && !filtered;
  const noMatch = data !== undefined && items.length === 0 && !noApps;

  return (
    <div className="grid gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-[26px] font-semibold leading-tight">Subscriptions</h1>
          {counts ? (
            <p className="mt-1 text-xs text-muted-foreground">
              Every app {shortName} pays for: {counts.all.toLocaleString('en-IN')}{' '}
              {counts.all === 1 ? 'app' : 'apps'}.
            </p>
          ) : (
            <Skeleton className="mt-2 h-4 w-72" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void exportAll()}
            disabled={exporting || !counts}
          >
            <Download aria-hidden="true" />
            {exporting ? 'Exporting…' : 'Export'}
          </Button>
          {canImportApps(role) && (
            <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
              <Upload aria-hidden="true" />
              Import from spreadsheet
            </Button>
          )}
          <Button
            asChild
            variant="outline"
            size="sm"
            className="border-primary/30 bg-primary/5 text-primary"
          >
            <Link to={paths.contractReader(company.slug)}>
              <FileText aria-hidden="true" />
              Read a contract with AI
            </Link>
          </Button>
          {canAddApp(role) && (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus aria-hidden="true" />
              Add an app
            </Button>
          )}
        </div>
      </header>

      <SubscriptionsToolbar
        query={query}
        counts={counts}
        departments={options.data?.departments ?? []}
        owners={options.data?.owners ?? []}
        update={update}
        onClear={clear}
        filtered={filtered}
      />

      <Card className="overflow-hidden" aria-busy={list.isFetching && !isFetchingNextPage}>
        {selected.size > 0 && (
          <BulkBar
            count={selected.size}
            canChangeOwner={canChangeOwner}
            onChangeOwner={() => setOwnerOpen(true)}
            onExport={() => {
              exportSubscriptions(picked, 'selected-subscriptions.csv');
              toast.success(`Exported ${picked.length} ${picked.length === 1 ? 'app' : 'apps'}`);
            }}
            onClear={() => setSelected(new Set())}
          />
        )}

        {list.isPending ? (
          <SubscriptionsSkeleton desktop={isDesktop} />
        ) : list.isError && !data ? (
          <div className="p-4">
            <InlineError
              message="We couldn't load your apps."
              onRetry={() => void list.refetch()}
            />
          </div>
        ) : noApps ? (
          <div className="px-6 py-12 text-center">
            <h2 className="font-heading text-xl font-semibold">No apps yet</h2>
            <p className="mx-auto mt-1 max-w-sm text-muted-foreground">
              {canAddApp(role)
                ? 'Import your spreadsheet or add your first app to see what you pay for.'
                : 'Ask an owner or admin to add your company’s apps.'}
            </p>
            {canAddApp(role) && (
              <div className="mt-4 flex flex-wrap justify-center gap-3">
                {canImportApps(role) && (
                  <Button variant="outline" onClick={() => setImportOpen(true)}>
                    <Upload aria-hidden="true" />
                    Import from spreadsheet
                  </Button>
                )}
                <Button onClick={() => setAddOpen(true)}>
                  <Plus aria-hidden="true" />
                  Add an app
                </Button>
              </div>
            )}
          </div>
        ) : noMatch ? (
          <div className="px-6 py-12 text-center">
            <h2 className="font-heading text-xl font-semibold">No apps match</h2>
            <p className="mt-1 text-muted-foreground">Try a different search or filter.</p>
            <Button className="mt-4" onClick={clear}>
              Show all apps
            </Button>
          </div>
        ) : isDesktop ? (
          <SubscriptionsTable
            items={items}
            slug={company.slug}
            selectable={selectable}
            selected={selected}
            onToggle={toggle}
            onToggleAll={toggleAll}
            sort={query.sort}
            onSort={(field) => update({ sort: nextSort(query.sort, field) })}
          />
        ) : (
          <SubscriptionCards
            items={items}
            slug={company.slug}
            selectable={selectable}
            selected={selected}
            onToggle={toggle}
          />
        )}
      </Card>

      {items.length > 0 && (
        <footer className="grid gap-3 text-xs text-muted-foreground">
          {hasNextPage && (
            <div ref={end} className="flex justify-center">
              {isFetchingNextPage ? (
                <Skeleton className="h-10 w-full" aria-label="Loading more" />
              ) : typeof IntersectionObserver === 'undefined' ? (
                <Button variant="outline" onClick={() => void fetchNextPage()}>
                  Show more
                </Button>
              ) : null}
            </div>
          )}
          {list.isFetchNextPageError && (
            <InlineError
              message="We couldn't load more apps."
              onRetry={() => void fetchNextPage()}
            />
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="status">
              {total === null
                ? `Showing ${items.length.toLocaleString('en-IN')}`
                : `Showing ${items.length.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')}`}
            </p>
            <p>Click any app to see who uses it</p>
          </div>
        </footer>
      )}

      {canAddApp(role) && (
        <AddAppSheet open={addOpen} onOpenChange={setAddOpen} options={options.data} />
      )}
      {canImportApps(role) && <ImportDialog open={importOpen} onOpenChange={setImportOpen} />}
      <ChangeOwnerDialog
        open={ownerOpen}
        onOpenChange={setOwnerOpen}
        apps={picked}
        options={options.data}
        onDone={() => setSelected(new Set())}
      />
    </div>
  );
}
