import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { SubscriptionFilter, SubscriptionQuery, SubscriptionSort } from '@/api/subscriptions';

const FILTERS: SubscriptionFilter[] = [
  'all',
  'needs-look',
  'renewing-soon',
  'overlapping',
  'cancelled',
];
const SORTS: SubscriptionSort[] = ['name', 'cost', 'renews'];

/** The list's filters live in the URL, so a link or the Back button restores the same view. */
export function useSubscriptionParams() {
  const [params, setParams] = useSearchParams();

  const query = useMemo((): SubscriptionQuery => {
    const filter = params.get('filter') as SubscriptionFilter | null;
    const sort = params.get('sort');
    const base = sort?.replace(/^-/, '') as SubscriptionSort;
    return {
      search: params.get('q') ?? undefined,
      filter: filter && FILTERS.includes(filter) ? filter : 'all',
      dept: params.get('dept') ?? undefined,
      owner: params.get('owner') ?? undefined,
      sort: sort && SORTS.includes(base) ? (sort as SubscriptionQuery['sort']) : undefined,
    };
  }, [params]);

  /** Change some filters. */
  const update = useCallback(
    (patch: Partial<Record<'q' | 'filter' | 'dept' | 'owner' | 'sort', string | undefined>>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          Object.entries(patch).forEach(([k, v]) => {
            if (v === undefined || v === '' || v === 'all') next.delete(k);
            else next.set(k, v);
          });
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const clear = useCallback(() => setParams({}, { replace: true }), [setParams]);
  const filtered = Boolean(query.search || query.dept || query.owner || query.filter !== 'all');

  return { query, update, clear, filtered };
}
