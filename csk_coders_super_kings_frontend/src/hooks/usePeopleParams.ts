import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { PeopleFilter, PeopleQuery } from '@/api/people';

export const PEOPLE_FILTERS: PeopleFilter[] = ['unused', 'left_with_seats', 'moved', 'inactive30'];
const ID = /^[\w-]{1,64}$/;

type Patch = Partial<Record<'filter' | 'q' | 'person', string | undefined>>;

/** The screen's state lives in the URL (?filter=moved&q=karan&person=…), so links and Back keep it. */
export function usePeopleParams() {
  const [params, setParams] = useSearchParams();

  const query = useMemo((): PeopleQuery => {
    const filter = params.get('filter') as PeopleFilter | null;
    const search = params.get('q')?.trim().slice(0, 100);
    return {
      filter: filter && PEOPLE_FILTERS.includes(filter) ? filter : undefined,
      search: search || undefined,
    };
  }, [params]);

  const raw = params.get('person');
  const personId = raw && ID.test(raw) ? raw : null;

  const update = useCallback(
    (patch: Patch) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  /** Everyone again: no filter, no search (the chosen person stays). */
  const clearFilters = useCallback(() => update({ filter: undefined, q: undefined }), [update]);
  return { query, personId, update, clearFilters, filtered: Boolean(query.filter || query.search) };
}
