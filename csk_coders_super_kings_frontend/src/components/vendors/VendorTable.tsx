import { Search, X } from 'lucide-react';
import type { VendorListItem } from '@/api/vendors';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { RenewalDate, VendorLogo } from './VendorBits';
import { changeTone, formatChange } from './vendorFormat';

/** How many vendors the list shows before "Show all". */
export const TOP_N = 8;

interface Props {
  items: VendorListItem[];
  /** Vendors in the whole company (for "Showing top 8 of 41"). */
  companyTotal: number;
  search: string;
  onSearchChange: (value: string) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  showAll: boolean;
  onShowAllChange: (showAll: boolean) => void;
  /** A new search is loading; the old results stay on screen. */
  isFetching: boolean;
}

/** Left side of the Vendors page: search, then vendors by yearly spend. */
export function VendorTable(props: Props) {
  const {
    items,
    companyTotal,
    search,
    onSearchChange,
    selectedId,
    onSelect,
    showAll,
    onShowAllChange,
    isFetching,
  } = props;
  const searching = search.trim() !== '';
  const visible = searching || showAll ? items : items.slice(0, TOP_N);

  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="border-b border-border p-3">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search vendors or apps"
            aria-label="Search vendors or apps"
            className="pl-9 pr-10"
          />
          {searching && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-control text-muted-foreground hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {searching && items.length === 0 ? (
        <div className="grid justify-items-center gap-3 p-8 text-center">
          <p className="font-semibold">No vendors match “{search.trim()}”</p>
          <p className="text-muted-foreground">
            Try a shorter name, or search for one of their apps.
          </p>
          <Button type="button" variant="outline" onClick={() => onSearchChange('')}>
            Clear search
          </Button>
        </div>
      ) : (
        <div
          aria-busy={isFetching}
          className={cn('transition-opacity', isFetching && 'opacity-60')}
        >
          {/* 768px and up: a table */}
          <table className="hidden w-full text-left md:table">
            <caption className="sr-only">
              Vendors by yearly spend. Choose a vendor to see its details.
            </caption>
            <thead>
              <tr className="border-b border-border bg-background/60 text-xs text-muted-foreground">
                <th scope="col" className="px-4 py-2.5 font-semibold">
                  Vendor
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                  Yearly spend
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                  vs last year
                </th>
                <th scope="col" className="px-4 py-2.5 font-semibold">
                  Next renewal
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((v) => {
                const selected = v.id === selectedId;
                return (
                  <tr
                    key={v.id}
                    onClick={() => onSelect(v.id)}
                    className={cn(
                      'cursor-pointer border-b border-border last:border-0 hover:bg-background/70',
                      selected && 'bg-primary/[0.06] hover:bg-primary/[0.08]',
                    )}
                  >
                    <td className="px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <VendorLogo name={v.name} />
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelect(v.id);
                            }}
                            aria-current={selected ? 'true' : undefined}
                            className="rounded-sm text-left font-semibold text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                          >
                            {v.name}
                          </button>
                          {v.products && (
                            <p className="truncate text-xs text-muted-foreground">{v.products}</p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">
                      {v.yearlySpend.formatted}
                    </td>
                    <td
                      className={cn(
                        'whitespace-nowrap px-3 py-3 text-right tabular-nums',
                        changeTone(v.changeVsLastYear),
                      )}
                    >
                      {formatChange(v.changeVsLastYear)}
                    </td>
                    <td className="px-4 py-3">
                      <RenewalDate iso={v.nextRenewal} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Under 768px: one card per vendor */}
          <ul className="grid gap-2 p-3 md:hidden" aria-label="Vendors by yearly spend">
            {visible.map((v) => {
              const selected = v.id === selectedId;
              return (
                <li key={v.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(v.id)}
                    aria-current={selected ? 'true' : undefined}
                    className={cn(
                      'flex w-full min-w-0 items-start gap-3 rounded-control border border-border bg-card p-3 text-left',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                      selected && 'border-primary/40 bg-primary/[0.06]',
                    )}
                  >
                    <VendorLogo name={v.name} />
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-semibold">{v.name}</span>
                        <span className="whitespace-nowrap font-semibold tabular-nums">
                          {v.yearlySpend.formatted}
                        </span>
                      </span>
                      {v.products && (
                        <span className="truncate text-xs text-muted-foreground">{v.products}</span>
                      )}
                      <span className="flex flex-wrap justify-between gap-x-3 text-xs">
                        <span className={changeTone(v.changeVsLastYear)}>
                          {formatChange(v.changeVsLastYear)} vs last year
                        </span>
                        <span className="text-muted-foreground">
                          Renews <RenewalDate iso={v.nextRenewal} />
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
            <p aria-live="polite">
              {searching
                ? `${items.length} ${items.length === 1 ? 'vendor matches' : 'vendors match'} “${search.trim()}”`
                : showAll || items.length <= TOP_N
                  ? `Showing all ${companyTotal} vendors by spend`
                  : `Showing top ${TOP_N} of ${companyTotal} vendors by spend`}
            </p>
            {!searching && items.length > TOP_N && (
              <Button
                type="button"
                variant="link"
                size="link"
                onClick={() => onShowAllChange(!showAll)}
              >
                {showAll ? `Show top ${TOP_N}` : `Show all ${companyTotal}`}
              </Button>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

export function VendorTableSkeleton() {
  return (
    <Card className="grid gap-0 overflow-hidden" aria-hidden="true">
      <div className="border-b border-border p-3">
        <Skeleton className="h-11 w-full" />
      </div>
      {Array.from({ length: 6 }, (_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-0"
        >
          <Skeleton className="size-8" />
          <div className="grid flex-1 gap-1.5">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-3 w-40" />
          </div>
          <Skeleton className="h-3.5 w-14" />
        </div>
      ))}
    </Card>
  );
}
