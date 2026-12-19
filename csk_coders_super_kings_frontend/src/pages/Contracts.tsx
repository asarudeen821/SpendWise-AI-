import { Plus, Search, Sparkles, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import type { ContractFilter, ContractListItem } from '@/api/contracts';
import { InlineError } from '@/components/common/InlineError';
import { AddContractDialog, UploadDocumentDialog } from '@/components/contracts/ContractDialogs';
import { ContractFilterChips } from '@/components/contracts/ContractFilterChips';
import {
  ContractKpiStrip,
  ContractKpiStripSkeleton,
} from '@/components/contracts/ContractKpiStrip';
import { ContractTable, ContractTableSkeleton } from '@/components/contracts/ContractTable';
import { FILTER_LABEL, isContractFilter } from '@/components/contracts/contractFormat';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useContractList } from '@/hooks/useContracts';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { paths } from '@/lib/paths';
import { canManageContracts, canReadContracts } from '@/lib/roles';

/** Search waits this long after the last key before asking the server. */
const SEARCH_DELAY_MS = 250;
/** Rows shown before "Show all", as on the board. */
export const TOP_N = 8;

/**
 * /m/:merchantSlug/contracts: every software contract, when it ends, the last day to change it,
 * and the signed document. The filter is in the URL (?filter=), and ?contract=<id> highlights one
 * contract (the Vendors page links here).
 */
export default function Contracts() {
  const company = useOutletContext<Membership>();
  useDocumentTitle(`Contracts · ${company.name}`);
  const canManage = canManageContracts(company.role);
  const canRead = canReadContracts(company.role);

  const [params, setParams] = useSearchParams();
  const rawFilter = params.get('filter');
  const filter: ContractFilter | null = isContractFilter(rawFilter) ? rawFilter : null;
  const highlightId = params.get('contract');

  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [adding, setAdding] = useState<'manual' | 'document' | null>(null);
  const [uploadFor, setUploadFor] = useState<ContractListItem | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setQuery(search), SEARCH_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [search]);

  const list = useContractList(filter, query);
  const pages = list.data?.pages;
  const first = pages?.[0];
  const items = useMemo(() => pages?.flatMap((p) => p.items) ?? [], [pages]);

  // A linked contract further down the list is shown without pressing "Show all".
  const linkedIndex = highlightId ? items.findIndex((c) => c.id === highlightId) : -1;
  const narrowed = filter !== null || query.trim() !== '';
  const expanded = showAll || narrowed || linkedIndex >= TOP_N;
  const visible = expanded ? items : items.slice(0, TOP_N);

  const setFilter = (next: ContractFilter | null) => {
    const p = new URLSearchParams(params);
    if (next) p.set('filter', next);
    else p.delete('filter');
    p.delete('contract');
    setParams(p, { replace: true });
  };

  const header = (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 max-w-2xl">
        <h1 className="font-heading text-[26px] font-semibold leading-tight">Contracts</h1>
        <p className="mt-1 text-muted-foreground">
          All your software contracts in one place: what you signed, when it ends, the last day to
          change it, and the document itself.
        </p>
      </div>
      {(canManage || canRead) && (
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() => setAdding('manual')}
            >
              <Plus aria-hidden="true" /> Add a contract
            </Button>
          )}
          {canRead && (
            <Button asChild className="h-11">
              <Link to={paths.contractReader(company.slug)}>
                <Sparkles aria-hidden="true" /> Read a contract with AI
              </Link>
            </Button>
          )}
        </div>
      )}
    </header>
  );

  // Mounted only while open, so each opening starts with an empty form.
  const dialogs = canManage && (
    <>
      {adding && (
        <AddContractDialog
          open
          withDocument={adding === 'document'}
          onOpenChange={(o) => !o && setAdding(null)}
          onAdded={(c) => {
            const p = new URLSearchParams(params);
            p.delete('filter');
            p.set('contract', c.id);
            setParams(p, { replace: true });
            setSearch('');
          }}
        />
      )}
      {uploadFor && (
        <UploadDocumentDialog
          key={uploadFor.id}
          contract={uploadFor}
          onClose={() => setUploadFor(null)}
        />
      )}
    </>
  );

  if (!first && list.isPending) {
    return (
      <div className="grid gap-4">
        {header}
        <ContractKpiStripSkeleton />
        <div className="flex flex-wrap gap-2" aria-hidden="true">
          <Skeleton className="h-10 w-64" />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-9 w-28 rounded-full" />
          ))}
        </div>
        <ContractTableSkeleton />
        <span className="sr-only" role="status">
          Loading contracts
        </span>
      </div>
    );
  }

  if (!first) {
    return (
      <div className="grid gap-4">
        {header}
        <InlineError
          message="We couldn't load your contracts."
          onRetry={() => void list.refetch()}
        />
        {dialogs}
      </div>
    );
  }

  if (first.summary.contracts === 0) {
    return (
      <div className="grid gap-4">
        {header}
        <Card className="p-8 text-center">
          <h2 className="font-heading text-xl font-semibold">No contracts yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-muted-foreground">
            {canManage
              ? 'Upload a signed contract and we keep track of when it ends and the last day to change it.'
              : 'When someone in your company adds a contract, it shows up here with its key dates.'}
          </p>
          {canManage && (
            <Button type="button" className="mt-4" onClick={() => setAdding('document')}>
              <Upload aria-hidden="true" /> Upload a contract
            </Button>
          )}
        </Card>
        {dialogs}
      </div>
    );
  }

  const searching = query.trim() !== '' || search.trim() !== '';
  const matching = first.total;

  return (
    <div className="grid gap-4">
      {header}
      <ContractKpiStrip summary={first.summary} filter={filter} onFilterChange={setFilter} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-[260px]">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by app, vendor or PO number"
            aria-label="Search by app, vendor or PO number"
            className="h-10 pl-9 pr-10"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-control text-muted-foreground hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
        <ContractFilterChips counts={first.counts} filter={filter} onChange={setFilter} />
      </div>

      {list.isError && (
        <InlineError message="We couldn't update the list." onRetry={() => void list.refetch()} />
      )}

      <Card className="min-w-0 overflow-hidden">
        {items.length === 0 ? (
          <div className="grid justify-items-center gap-3 p-8 text-center">
            <p className="font-semibold">
              {searching
                ? `No contracts match “${(query || search).trim()}”`
                : `No contracts in “${filter ? FILTER_LABEL[filter] : 'All'}”`}
            </p>
            <p className="text-muted-foreground">
              {searching
                ? 'Try the app, the vendor or the PO number.'
                : 'Nothing needs your attention here.'}
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setSearch('');
                setFilter(null);
              }}
            >
              Show all contracts
            </Button>
          </div>
        ) : (
          <ContractTable
            items={visible}
            highlightId={highlightId}
            onUpload={canManage ? setUploadFor : undefined}
            isFetching={(list.isFetching && !list.isFetchingNextPage) || search !== query}
          />
        )}
      </Card>

      {items.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
          <p>
            Showing {visible.length.toLocaleString('en-IN')} of {matching.toLocaleString('en-IN')}{' '}
            {matching === 1 ? 'contract' : 'contracts'} · “Last day to change” = end date minus the
            notice period in the contract.
          </p>
          {!expanded && items.length > TOP_N ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setShowAll(true)}>
              Show all {matching.toLocaleString('en-IN')}
            </Button>
          ) : list.hasNextPage ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          ) : null}
        </div>
      )}
      {dialogs}
    </div>
  );
}
