import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/api/api';
import type { Membership } from '@/api/auth';
import type { LicenceFilter } from '@/api/licences';
import { EmptyState } from '@/components/common/EmptyState';
import { InlineError } from '@/components/common/InlineError';
import { LicenceCards } from '@/components/licences/LicenceCards';
import { LicenceKpis } from '@/components/licences/LicenceKpis';
import { LicencesSkeleton } from '@/components/licences/LicencesSkeleton';
import { LicencesTable } from '@/components/licences/LicencesTable';
import { LicenceToolbar } from '@/components/licences/LicenceToolbar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import {
  reduceErrorText,
  useLicencePool,
  useReassignSeats,
  useReduceSeats,
} from '@/hooks/useLicences';
import { canManageLicences } from '@/lib/roles';

/** ?filter= in the URL. "unused" is what the overview links with. */
function readFilter(raw: string | null): LicenceFilter | undefined {
  if (raw === 'unassigned') return 'unassigned';
  if (raw === 'idle' || raw === 'unused') return 'idle';
  return undefined;
}

/** /m/:merchantSlug/licences: every seat you pay for, and what is happening to it. */
export default function Licences() {
  const company = useOutletContext<Membership>();
  useDocumentTitle(`Licences · ${company.name}`);
  const desktop = useIsDesktop();

  const [params, setParams] = useSearchParams();
  const filter = readFilter(params.get('filter'));
  const setFilter = (next: LicenceFilter | undefined) =>
    setParams(next ? { filter: next } : {}, { replace: true });

  const pool = useLicencePool(filter);
  const give = useReassignSeats();
  const reduce = useReduceSeats(company.slug);
  const busy = give.isPending || reduce.isPending;
  const canManage = canManageLicences(company.role);

  const list = {
    items: pool.data?.items ?? [],
    slug: company.slug,
    canManage,
    busy,
    onGive: (item: Parameters<typeof give.mutate>[0]['item'], count: number) =>
      give.mutate({ item, count }),
    onReduce: (item: Parameters<typeof reduce.mutate>[0]['item'], count: number) =>
      reduce.mutate({ item, count }),
    // Shown under that app's button until the next try (a repeat idea is a toast instead)
    reduceError:
      reduce.isError &&
      reduce.variables &&
      !(reduce.error instanceof ApiError && reduce.error.status === 409)
        ? { id: reduce.variables.item.id, message: reduceErrorText(reduce.error) }
        : null,
  };

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="font-heading text-[26px] font-semibold leading-tight">Licences</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Every seat you pay for, and what is happening to it: given to someone and used, given to
          someone but not used, or not given to anyone at all.
        </p>
      </div>

      {pool.isError ? (
        <InlineError message="We couldn't load your seats." onRetry={() => void pool.refetch()} />
      ) : !pool.data ? (
        <LicencesSkeleton desktop={desktop} />
      ) : (
        <>
          <LicenceKpis kpis={pool.data.kpis} />
          <LicenceToolbar filter={filter} onFilter={setFilter} />

          {list.items.length === 0 ? (
            <Card>
              {filter ? (
                <EmptyState
                  title={
                    filter === 'unassigned'
                      ? 'No app has seats nobody holds'
                      : 'No app has many unused seats'
                  }
                  body="Every seat you pay for is in use. Nothing to reclaim right now."
                  action={
                    <Button variant="outline" onClick={() => setFilter(undefined)}>
                      Show all apps
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  title="No seats to show yet"
                  body="Add your subscriptions and we will show every seat you pay for and who is using it."
                  action={
                    <Button asChild>
                      <Link to={`/m/${encodeURIComponent(company.slug)}/subscriptions`}>
                        Go to subscriptions
                      </Link>
                    </Button>
                  }
                />
              )}
            </Card>
          ) : desktop ? (
            <LicencesTable {...list} />
          ) : (
            <LicenceCards {...list} />
          )}

          <p className="text-xs text-muted-foreground">
            Seats people asked for wait here until someone frees one. We always suggest reusing a
            seat before buying a new one.
          </p>
        </>
      )}
    </div>
  );
}
