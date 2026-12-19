import { Plus } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import type { Application } from '@/api/applications';
import type { Membership } from '@/api/auth';
import {
  AddApplicationDialog,
  ApproveDialog,
  AskOwnerDialog,
  BlockOrReplaceDialog,
  DecideDialog,
} from '@/components/applications/ApplicationDialogs';
import {
  ApplicationCards,
  ApplicationsSkeleton,
  ApplicationsTable,
} from '@/components/applications/ApplicationsList';
import {
  ApplicationsKpiStrip,
  ApplicationsKpiStripSkeleton,
} from '@/components/applications/ApplicationsKpiStrip';
import { ApplicationsToolbar } from '@/components/applications/ApplicationsToolbar';
import type { RowAction } from '@/components/applications/parts';
import { ShadowItBanner } from '@/components/applications/ShadowItBanner';
import { EmptyState } from '@/components/common/EmptyState';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useApplicationOptions, useApplications } from '@/hooks/useApplications';
import { useApplicationParams } from '@/hooks/useApplicationParams';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { paths } from '@/lib/paths';
import { canManageApplications } from '@/lib/roles';

type Open =
  | { kind: 'approve' | 'block' | 'replace' | 'ask-owner' | 'decide'; app: Application }
  | { kind: 'add' }
  | null;

const NO_ITEMS: Application[] = [];

/** /m/:merchantSlug/applications: every app people use, bought through procurement or not. */
export default function Applications() {
  const company = useOutletContext<Membership>();
  useDocumentTitle(`Applications · ${company.name}`);
  const canManage = canManageApplications(company.role);
  const isDesktop = useIsDesktop();

  const { query, update, clear, filtered } = useApplicationParams();
  const list = useApplications(query);
  // Loaded up front for people who decide, so the pickers are ready when a dialog opens
  const options = useApplicationOptions(canManage);
  const [open, setOpen] = useState<Open>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);

  const first = list.data?.pages[0];
  const items = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? NO_ITEMS, [list.data]);
  const shortName = company.name.split(' ')[0];
  const noApps = first !== undefined && first.counts.all === 0 && !filtered;
  const noMatch = first !== undefined && first.total === 0 && !noApps;

  const onAction = (action: RowAction, app: Application) => {
    if (action === 'move') setOpen({ kind: 'replace', app });
    else setOpen({ kind: action, app });
  };
  const close = (isOpen: boolean) => {
    if (!isOpen) setOpen(null);
  };
  const reviewThem = () => {
    update({ status: 'NOT_APPROVED', foundBy: undefined, q: undefined });
    listRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    (tableRef.current ?? listRef.current)?.focus();
  };
  const dialogApp = open && open.kind !== 'add' ? open.app : null;

  return (
    <div className="grid gap-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <h1 className="font-heading text-[26px] font-semibold leading-tight">Applications</h1>
          <p className="mt-1 text-muted-foreground">
            Every app people use at {shortName}, whether procurement bought it or not. Apps found on
            company cards or through Google and Microsoft sign-in show up here as{' '}
            <strong className="text-foreground">not approved</strong> so you can decide what to do.
          </p>
        </div>
        {canManage && (
          <Button variant="outline" onClick={() => setOpen({ kind: 'add' })}>
            <Plus aria-hidden="true" />
            Add an app
          </Button>
        )}
      </header>

      {first ? (
        <ApplicationsKpiStrip kpis={first.kpis} />
      ) : (
        list.isPending && <ApplicationsKpiStripSkeleton />
      )}
      {first && <ShadowItBanner kpis={first.kpis} onReview={reviewThem} />}

      <ApplicationsToolbar query={query} counts={first?.counts} update={update} />

      <div ref={listRef} tabIndex={-1} className="scroll-mt-4 focus:outline-none">
        <Card className="overflow-hidden" aria-busy={list.isFetching}>
          {list.isPending ? (
            <ApplicationsSkeleton desktop={isDesktop} />
          ) : list.isError && !first ? (
            <div className="p-4">
              <InlineError
                message="We couldn't load your apps."
                onRetry={() => void list.refetch()}
              />
            </div>
          ) : noApps ? (
            <EmptyState
              className="py-12"
              title="No apps found yet"
              body="Connect Google Workspace or Microsoft 365 and we'll list every app people sign in to, approved or not."
              action={
                <Button asChild>
                  <Link to={paths.companyPage(company.slug, 'integrations')}>
                    Connect Google Workspace
                  </Link>
                </Button>
              }
            />
          ) : noMatch ? (
            <EmptyState
              className="py-12"
              title="No apps match"
              body="Try a different search or filter."
              action={<Button onClick={clear}>Show all apps</Button>}
            />
          ) : isDesktop ? (
            <ApplicationsTable
              ref={tableRef}
              items={items}
              canManage={canManage}
              onAction={onAction}
            />
          ) : (
            <ApplicationCards items={items} canManage={canManage} onAction={onAction} />
          )}
        </Card>
      </div>

      {first && first.total > 0 && (
        <footer className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <p role="status">
            Showing {items.length.toLocaleString('en-IN')} of {first.total.toLocaleString('en-IN')}{' '}
            {first.total === 1 ? 'app' : 'apps'} · One app can have several subscriptions (for
            example two Adobe plans bought by different teams).
          </p>
          {list.hasNextPage && (
            <Button
              variant="outline"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {list.isFetchingNextPage ? 'Loading…' : 'Show more'}
            </Button>
          )}
        </footer>
      )}
      {list.isError && first && (
        <InlineError
          message="We couldn't load more apps."
          onRetry={() => void list.fetchNextPage()}
        />
      )}

      {canManage && (
        <>
          <ApproveDialog
            app={dialogApp}
            open={open?.kind === 'approve'}
            onOpenChange={close}
            options={options.data}
          />
          <BlockOrReplaceDialog
            app={dialogApp}
            open={open?.kind === 'block' || open?.kind === 'replace'}
            replace={open?.kind === 'replace'}
            onOpenChange={close}
            options={options.data}
          />
          <AskOwnerDialog
            app={dialogApp}
            open={open?.kind === 'ask-owner'}
            onOpenChange={close}
            options={options.data}
          />
          <DecideDialog
            app={dialogApp}
            open={open?.kind === 'decide'}
            onOpenChange={close}
            onChoose={(choice) => dialogApp && setOpen({ kind: choice, app: dialogApp })}
          />
          <AddApplicationDialog
            open={open?.kind === 'add'}
            onOpenChange={close}
            options={options.data}
          />
        </>
      )}
    </div>
  );
}
