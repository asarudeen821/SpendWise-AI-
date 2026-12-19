import { useEffect, useRef } from 'react';
import type { ContractListItem } from '@/api/contracts';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate } from '@/lib/formatDate';
import { cn } from '@/lib/utils';
import { DocumentCell, NoticeCell, StatusPill } from './ContractBits';
import { contractSubtitle, formatContractValue } from './contractFormat';

interface Props {
  items: ContractListItem[];
  /** A contract linked to (?contract=): highlighted and scrolled into view. */
  highlightId: string | null;
  /** Roles that can upload get "Missing · upload"; others see "Missing". */
  onUpload?: (contract: ContractListItem) => void;
  /** A new filter or search is loading; the old rows stay on screen. */
  isFetching: boolean;
}

const autoRenewText = (c: ContractListItem) => (c.autoRenew ? 'Yes' : 'No (needs signing)');
const title = (c: ContractListItem) => c.appName ?? c.reference ?? c.vendorName;

const TH = 'px-3 py-2.5 font-semibold first:pl-4 last:pr-4';
const TD = 'px-3 py-3 align-middle first:pl-4 last:pr-4';

export function ContractTable({ items, highlightId, onUpload, isFetching }: Props) {
  const highlighted = useRef<HTMLElement | null>(null);
  useEffect(() => {
    highlighted.current?.scrollIntoView?.({ block: 'center' });
  }, [highlightId]);

  const refFor = (id: string) => (el: HTMLElement | null) => {
    if (id === highlightId) highlighted.current = el;
  };

  return (
    <div aria-busy={isFetching} className={cn('transition-opacity', isFetching && 'opacity-60')}>
      {/* 768px and up: a table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[860px] text-left text-sm">
          <caption className="sr-only">
            Contracts: what needs a decision first, then by end date.
          </caption>
          <thead>
            <tr className="border-b border-border bg-background/60 text-xs text-muted-foreground">
              <th scope="col" className={TH}>
                Contract
              </th>
              <th scope="col" className={TH}>
                Value a year
              </th>
              <th scope="col" className={TH}>
                Ends
              </th>
              <th scope="col" className={TH}>
                Last day to change
              </th>
              <th scope="col" className={TH}>
                Auto-renews
              </th>
              <th scope="col" className={TH}>
                Document
              </th>
              <th scope="col" className={TH}>
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr
                key={c.id}
                ref={refFor(c.id)}
                aria-current={c.id === highlightId ? 'true' : undefined}
                className={cn(
                  'border-b border-border last:border-0',
                  c.id === highlightId && 'bg-primary/[0.06]',
                )}
              >
                <td className={TD}>
                  <p className="font-semibold">{title(c)}</p>
                  <p className="text-xs text-muted-foreground">
                    {contractSubtitle(c.vendorName, c.reference)}
                  </p>
                </td>
                <td className={cn(TD, 'whitespace-nowrap font-semibold tabular-nums')}>
                  {formatContractValue(c.valuePerYear.value)}
                </td>
                <td className={cn(TD, 'whitespace-nowrap')}>{formatDate(c.endDate)}</td>
                <td className={TD}>
                  <NoticeCell noticeDate={c.noticeDate} daysToNotice={c.daysToNotice} />
                </td>
                <td className={cn(TD, 'whitespace-nowrap')}>{autoRenewText(c)}</td>
                <td className={cn(TD, 'max-w-[220px]')}>
                  <DocumentCell contract={c} onUpload={onUpload} />
                </td>
                <td className={TD}>
                  <StatusPill status={c.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Under 768px: one card per contract */}
      <ul className="grid gap-2 p-3 md:hidden" aria-label="Contracts">
        {items.map((c) => (
          <li
            key={c.id}
            ref={refFor(c.id)}
            aria-current={c.id === highlightId ? 'true' : undefined}
            className={cn(
              'grid gap-2 rounded-control border border-border bg-card p-3',
              c.id === highlightId && 'border-primary/40 bg-primary/[0.06]',
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-semibold">{title(c)}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {contractSubtitle(c.vendorName, c.reference)}
                </p>
              </div>
              <StatusPill status={c.status} />
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
              <div>
                <dt className="text-muted-foreground">Value a year</dt>
                <dd className="font-semibold tabular-nums">
                  {formatContractValue(c.valuePerYear.value)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Ends</dt>
                <dd>{formatDate(c.endDate)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Last day to change</dt>
                <dd>
                  <NoticeCell noticeDate={c.noticeDate} daysToNotice={c.daysToNotice} />
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Auto-renews</dt>
                <dd>{autoRenewText(c)}</dd>
              </div>
              <div className="col-span-2 min-w-0">
                <dt className="text-muted-foreground">Document</dt>
                <dd className="min-w-0">
                  <DocumentCell contract={c} onUpload={onUpload} />
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ContractTableSkeleton() {
  return (
    <Card className="grid gap-0 overflow-hidden" aria-hidden="true">
      <div className="border-b border-border bg-background/60 px-4 py-3">
        <Skeleton className="h-3 w-64" />
      </div>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div
          key={i}
          className="flex items-center gap-4 border-b border-border px-4 py-3 last:border-0"
        >
          <div className="grid flex-1 gap-1.5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-28" />
          </div>
          <Skeleton className="hidden h-4 w-16 md:block" />
          <Skeleton className="hidden h-4 w-20 md:block" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="hidden h-4 w-28 md:block" />
          <Skeleton className="h-5 w-20 rounded-md" />
        </div>
      ))}
    </Card>
  );
}
