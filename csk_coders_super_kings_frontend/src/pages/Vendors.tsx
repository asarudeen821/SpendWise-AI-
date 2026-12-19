import { useEffect, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { VendorDetailPanel } from '@/components/vendors/VendorDetailPanel';
import { VendorKpiStrip, VendorKpiStripSkeleton } from '@/components/vendors/VendorKpiStrip';
import { VendorTable, VendorTableSkeleton } from '@/components/vendors/VendorTable';
import { Skeleton } from '@/components/ui/skeleton';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useVendorList } from '@/hooks/useVendors';
import { paths } from '@/lib/paths';

/** Search waits this long after the last key before asking the server. */
const SEARCH_DELAY_MS = 250;

/**
 * /m/:merchantSlug/vendors: who the company buys software from, what it spends with each,
 * and what is coming up. List on the left, the chosen vendor on the right. On phones the
 * vendor opens over the list. The chosen vendor is in the URL (?vendor=), so links work.
 */
export default function Vendors() {
  const company = useOutletContext<Membership>();
  useDocumentTitle(`Vendors · ${company.name}`);

  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const wide = useMediaQuery('(min-width: 1024px)');

  useEffect(() => {
    const t = window.setTimeout(() => setQuery(search), SEARCH_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [search]);

  const list = useVendorList(query);
  const data = list.data;
  const items = data?.items ?? [];
  const chosen = params.get('vendor');
  // On wide screens the biggest vendor is shown until another is chosen.
  const selectedId = chosen ?? (wide ? (items[0]?.id ?? null) : null);

  const select = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('vendor', id);
    else next.delete('vendor');
    // On phones, opening a vendor is a step the Back button should undo.
    setParams(next, { replace: wide });
  };

  return (
    <div className="grid gap-4">
      <header>
        <h1 className="font-heading text-[26px] font-semibold leading-tight">Vendors</h1>
        <p className="mt-1 max-w-2xl text-muted-foreground">
          Who you buy software from, how much you spend with each, and what is coming up. Click a
          vendor to see its apps, contracts and contacts.
        </p>
      </header>

      {!data && list.isPending ? (
        <>
          <VendorKpiStripSkeleton />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,6fr)_minmax(0,7fr)]">
            <VendorTableSkeleton />
            <Card className="hidden p-5 lg:grid lg:gap-3" aria-hidden="true">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-[150px] w-full" />
            </Card>
          </div>
          <span className="sr-only" role="status">
            Loading vendors
          </span>
        </>
      ) : !data ? (
        <InlineError message="We couldn't load your vendors." onRetry={() => void list.refetch()} />
      ) : data.summary.vendors === 0 ? (
        <Card className="p-8 text-center">
          <h2 className="font-heading text-xl font-semibold">No vendors yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-muted-foreground">
            Vendors appear here as soon as you add your subscriptions. We group them by who you pay.
          </p>
          <Button asChild className="mt-4">
            <Link to={paths.companyPage(company.slug, 'subscriptions')}>Add subscriptions</Link>
          </Button>
        </Card>
      ) : (
        <>
          <VendorKpiStrip summary={data.summary} />
          {list.isError && (
            <InlineError
              message="We couldn't update the list."
              onRetry={() => void list.refetch()}
            />
          )}
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,6fr)_minmax(0,7fr)]">
            <VendorTable
              items={items}
              companyTotal={data.summary.vendors}
              search={search}
              onSearchChange={setSearch}
              selectedId={selectedId}
              onSelect={select}
              showAll={showAll}
              onShowAllChange={setShowAll}
              isFetching={list.isFetching || search !== query}
            />
            {wide && selectedId && (
              <Card className="lg:sticky lg:top-4">
                <VendorDetailPanel
                  key={selectedId}
                  vendorId={selectedId}
                  slug={company.slug}
                  role={company.role}
                  vendors={items}
                  onMerged={(id) => select(id)}
                />
              </Card>
            )}
          </div>

          {!wide && (
            <Dialog open={selectedId !== null} onOpenChange={(open) => !open && select(null)}>
              <DialogContent className="inset-0 left-0 top-0 h-full w-full max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-none border-0 p-0">
                <DialogTitle className="sr-only">Vendor details</DialogTitle>
                {selectedId && (
                  <VendorDetailPanel
                    key={selectedId}
                    vendorId={selectedId}
                    slug={company.slug}
                    role={company.role}
                    vendors={items}
                    onMerged={(id) => select(id)}
                    onBack={() => select(null)}
                  />
                )}
              </DialogContent>
            </Dialog>
          )}
        </>
      )}
    </div>
  );
}
