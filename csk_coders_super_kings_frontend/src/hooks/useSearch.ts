import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { SEARCH_MAX, SEARCH_MIN, searchCompany } from '@/api/search';
import { useSession } from '@/hooks/useSession';

/** How long typing must pause before the palette asks the server. */
export const SEARCH_DEBOUNCE_MS = 250;

export const searchKeys = {
  results: (companyId: string | null, q: string) => ['search', companyId, q] as const,
};

/** `value`, once it has stopped changing for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * The Ctrl K palette's search: asks GET /search once typing pauses for 250 ms and there are
 * 2 or more characters. While the next answer comes, the last one stays on screen.
 */
export function useCompanySearch(query: string) {
  const { companyId } = useSession();
  const q = useDebounced(query.trim().slice(0, SEARCH_MAX), SEARCH_DEBOUNCE_MS);
  const enabled = companyId !== null && q.length >= SEARCH_MIN;
  const result = useQuery({
    queryKey: searchKeys.results(companyId, q),
    queryFn: () => searchCompany(q),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  return { ...result, q, enabled };
}
